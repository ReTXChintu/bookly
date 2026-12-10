#!/bin/bash
# Runs one narration job to completion on the Mac, retrying after a crash.
#   run_job.sh <epub> <job dir> [extra job.py arguments]
# Start it with nohup so it keeps going after the ssh session ends.
cd "$(dirname "$0")" || exit 1
export PATH=/opt/homebrew/bin:$PATH PYTORCH_ENABLE_MPS_FALLBACK=1 PYTHONWARNINGS=ignore
# The Kokoro voices live in their own environment, apart from Chatterbox's.
venv=.venv
case " $* " in *" --model heart "* | *" --model emma "*) venv=.venv-kokoro ;; esac
source "$venv/bin/activate"

epub=$1
job=$2
shift 2
mkdir -p "$job"
echo $$ > "$job/runner.pid"

attempt=1
while [ "$attempt" -le 5 ]; do
  # caffeinate keeps the Mac awake for as long as the job runs.
  caffeinate -i python -u job.py run "$epub" "$job" "$@"
  code=$?
  [ "$code" -eq 0 ] && break
  # 75 is job.py asking for a fresh process to free memory: not a failure, so no attempt is used up.
  [ "$code" -eq 75 ] && continue
  echo "attempt $attempt stopped (exit $code); retrying in 10s" >&2
  attempt=$((attempt + 1))
  sleep 10
done
rm -f "$job/runner.pid"
