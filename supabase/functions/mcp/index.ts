// The Claude connector: a remote MCP server (brief, "AI via MCP connector"). Add
// https://<project>.supabase.co/functions/v1/mcp as a custom connector in Claude; it signs in
// through Supabase's OAuth server and the app's consent screen (src/app/oauth/consent.tsx).
//
// Every read runs as the signed-in user, under row-level security. Changes go through database
// functions that log them for undo; Claude's tokens can't write to the tables directly.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0';
import { pipeline } from 'npm:@supabase/middleware@1';
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1';
import { z } from 'npm:zod@^4.3.6';
import {
  ToolError,
  backendSource,
  deleteSession,
  getPlan,
  getPrediction,
  getRecentTraining,
  getRecovery,
  londonToday,
  moveSession,
  setMonthlyGoal,
  updateTrainingPreferences,
  upsertSession,
} from './tools.js';

const INSTRUCTIONS = `Reads and edits one person's training plan for the London T100, an Olympic-distance triathlon (1.5 km swim, 40 km bike, 10 km run) on 22 August 2027.

Call get_plan before changing anything: it has today's date, the session ids, the activity codes and each week's check. For "rework my week", also read get_recent_training and get_recovery.

How the plan works:
- Key sessions (key: true) are the ones a week is built around: the swims marked key, the long ride, the long run. Move or keep them; change the others first.
- Nothing replaces swimming, and a spin class doesn't replace the long outdoor ride.
- Too many hard days is the main risk. Keep to the week's hard-session cap, avoid hard days back to back, and leave a rest day.
- One missed session never changes the monthly goals or phases.
- A missed session stays in the past: move it to a later day, or mark it skipped.
- Done sessions can't be changed.
- The season is filled in a month at a time. A month with no sessions yet isn't empty by mistake.
- training_preferences in get_plan is the one file of how this person likes to train. Each new month is built from it. Respect it, and its notes, in everything you change.
- When they ask for a lasting change ("swim on Fridays from now on"), change the planned sessions and call update_training_preferences. For a one-off, change only the session.
- changes_made_to_the_plan_lately is how the plan now differs from how it was first made, whoever changed it. If something repeats and isn't in the preferences yet, offer to add it; don't do it unasked.

Say what you plan to change and get a yes before changing it, unless the person has already asked for that exact change. After a change, pass on anything in this_change and to_fix that matters. Every change is logged and can be undone in the app.`;

const date = z.string().describe('YYYY-MM-DD');
const range = { from: date, to: date };
const read = { readOnlyHint: true, openWorldHint: false };

// deno-lint-ignore no-explicit-any
function connectorStore(db: any) {
  const call = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args);
    // The database functions explain refusals in plain words (P0001).
    if (error) throw error.code === 'P0001' ? new ToolError(error.message) : new Error(error.message);
    return data;
  };
  return {
    saveSession: (id: string | null, values: Record<string, unknown>, summary: string) =>
      call('connector_save_session', { p_id: id, p_values: values, p_summary: summary }),
    deleteSession: (id: string, summary: string) => call('connector_delete_session', { p_id: id, p_summary: summary }),
    saveGoal: (id: string | null, values: Record<string, unknown>, summary: string) =>
      call('connector_save_goal', { p_id: id, p_values: values, p_summary: summary }),
    savePreferences: (body: unknown, summary: string) => call('connector_save_preferences', { p_body: body, p_summary: summary }),
  };
}

// deno-lint-ignore no-explicit-any
function buildServer(db: any) {
  const server = new McpServer({ name: 'three', title: 'Three', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const context = () => ({ source: backendSource(db), store: connectorStore(db), today: londonToday(new Date()) });

  // deno-lint-ignore no-explicit-any
  const run = (tool: (ctx: any, args: any) => Promise<unknown>) => async (args: unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await tool(context(), args)) }] };
    } catch (e) {
      if (!(e instanceof ToolError)) console.error('Connector tool failed', e);
      const text = e instanceof ToolError ? e.message : 'Something went wrong reading or saving the plan. Nothing more was changed.';
      return { content: [{ type: 'text' as const, text }], isError: true };
    }
  };

  server.registerTool(
    'get_plan',
    {
      title: 'Get the plan',
      description: 'Race, phases, the season, training preferences, monthly goals and sessions for a date range, with each week’s targets, totals and anything to fix, and the activities a session can be. Up to 123 days.',
      inputSchema: z.object(range),
      annotations: read,
    },
    run(getPlan),
  );
  server.registerTool(
    'get_recent_training',
    {
      title: 'Get recent training',
      description: 'Completed workouts for a date range with distance, pace, heart rate, effort and notes, plus sessions skipped (and why) or missed.',
      inputSchema: z.object(range),
      annotations: read,
    },
    run(getRecentTraining),
  );
  server.registerTool(
    'get_recovery',
    {
      title: 'Get recovery',
      description: 'WHOOP recovery, HRV, resting heart rate, sleep and strain for a date range, by the day woken up.',
      inputSchema: z.object(range),
      annotations: read,
    },
    run(getRecovery),
  );
  server.registerTool(
    'get_prediction',
    {
      title: 'Get the predicted finish',
      description: 'The current predicted race finish with its likely range and time per leg, the leg with most to gain, and the history.',
      inputSchema: z.object({}),
      annotations: read,
    },
    run(getPrediction),
  );
  server.registerTool(
    'upsert_session',
    {
      title: 'Add or change a session',
      description:
        'Adds a planned session (leave out id; give date and activity), or changes one by id. Only give what should change. To skip a session set status to "skipped"; "planned" brings it back. Give minutes for easy, endurance, long, technique and strength sessions, or steps for exact work; classes have a fixed length.',
      inputSchema: z.object({
        id: z.string().optional().describe('The session to change, from get_plan. Leave out to add one.'),
        date: date.optional(),
        activity: z.string().optional().describe('A code or name from get_plan’s activities, e.g. RUN or BRY'),
        session_type: z.enum(['easy', 'endurance', 'tempo', 'intervals', 'long', 'technique', 'brick', 'strength', 'class', 'rest', 'test']).optional(),
        minutes: z.number().int().min(10).max(480).optional().describe('Whole session, with warm-up and cool-down'),
        steps: z
          .array(z.object({ part: z.enum(['warmup', 'main', 'cooldown']), minutes: z.number().min(0.5).max(480), effort: z.number().int().min(1).max(10) }))
          .max(60)
          .optional()
          .describe('In order. Effort is out of 10; give the easy minutes between repeats as their own main steps.'),
        title: z.string().min(1).max(80).optional().describe('Only for a name of its own; otherwise it’s named by type'),
        purpose: z.string().max(200).optional().describe('One line on why'),
        status: z.enum(['planned', 'skipped']).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    run(upsertSession),
  );
  server.registerTool(
    'move_session',
    {
      title: 'Move a session',
      description: 'Moves a planned session to another day, today or later. To swap two sessions, move each one.',
      inputSchema: z.object({ id: z.string(), date }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    run(moveSession),
  );
  server.registerTool(
    'delete_session',
    {
      title: 'Remove a session',
      description: 'Removes a planned session. To record that one was missed, set its status to skipped instead.',
      inputSchema: z.object({ id: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    run(deleteSession),
  );
  server.registerTool(
    'set_monthly_goal',
    {
      title: 'Set a monthly goal',
      description: 'Adds a month’s goal, or changes the one of the same kind and sport (or the one with this id).',
      inputSchema: z.object({
        id: z.string().optional(),
        month: z.string().describe('YYYY-MM'),
        kind: z.enum(['distance', 'time', 'pace', 'count']),
        sport: z.enum(['swim', 'bike', 'run', 'strength']),
        description: z.string().min(1).max(80).describe('How it reads, e.g. "1,500 m non-stop swim"'),
        target: z.number().positive().describe('distance: metres; time: seconds for a test (swim 400 m, bike 20 km, run 5 km); pace: seconds per 100 m swimming, per km otherwise; count: workouts in the month'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    run(setMonthlyGoal),
  );
  const weekday = z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']).nullable();
  const percent = z.number().int().min(50).max(120).nullable();
  server.registerTool(
    'update_training_preferences',
    {
      title: 'Update training preferences',
      description:
        'Changes the file each new month is built from. Only give what should change. It doesn’t touch sessions already planned. Use a note for anything the settings can’t say.',
      inputSchema: z.object({
        days: z
          .object({
            strength_1: weekday, strength_2: weekday, swim_1: weekday, swim_2: weekday,
            weekday_run: weekday, weekday_ride: weekday, long_ride: weekday, long_run: weekday,
          })
          .partial()
          .optional()
          .describe('The day for a session every week; null for its usual day. The short run follows the long ride.'),
        weekday_max_minutes: z.number().int().min(20).max(120).optional().describe('Longest session Monday to Friday'),
        planned_hard_session: z.boolean().optional().describe('Whether each week has one planned hard session'),
        length_percent: z
          .object({ swim: percent, bike: percent, run: percent, strength: percent })
          .partial()
          .optional()
          .describe('Session length against the season’s own, 50 to 120; null for 100. Long runs never grow more than 10% at a time.'),
        add_note: z.string().min(1).max(200).optional().describe('One sentence, in the person’s words where possible'),
        remove_note: z.string().optional().describe('The exact text of a note to remove'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    run(updateTrainingPreferences),
  );
  return server;
}

Deno.serve(
  pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], (req: Request, { supabase }: { supabase: unknown }) =>
    createMcpHandler(() => buildServer(supabase)).fetch(req),
  ),
);
