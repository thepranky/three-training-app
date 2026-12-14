-- A planned session is completed by at most one Apple Health workout.
create unique index workout_one_per_session on public.workout (matched_session_id)
  where matched_session_id is not null;
