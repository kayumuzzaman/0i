"""Makes this lab's sibling modules importable by plain name.

``corpus.py``, ``retrieval.py`` and ``postgres.py`` live at ``labs/13/``,
next to ``starter/`` and ``solution/`` rather than inside either of them, so
both targets and the checkpoint tests import the *same* file instead of two
copies of it. ``labs.13`` is not a valid Python package name (``13`` is not
an identifier), so this directory cannot be imported by its dotted path; it
is put on ``sys.path`` directly instead, the same way the lab's own
``run.py``-style scripts load it.
"""

import sys
from pathlib import Path

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.append(_HERE)
