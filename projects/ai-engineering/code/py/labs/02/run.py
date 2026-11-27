"""Run the doctor against YOUR machine: uv run python labs/02/run.py [--solution]

It reads only version output, port answers and whether keys are set; it makes no
request beyond http://localhost:11434 and never prints a key's value.
"""

import os
import sys
from pathlib import Path

from env import real_env

if sys.argv[1:] not in [[], ["--solution"]]:
    raise SystemExit("usage: run.py [--solution]")
if "--solution" in sys.argv:
    from solution.index import exit_code, render, run_doctor
else:
    from starter.index import exit_code, render, run_doctor

# The repository root is four folders above this file (code/py/labs/02).
os.chdir(Path(__file__).resolve().parents[4])
checks = run_doctor(real_env())
print(render(checks))
raise SystemExit(exit_code(checks))
