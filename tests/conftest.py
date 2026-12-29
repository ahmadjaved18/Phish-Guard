import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["PHISHGUARD_DB"] = str(Path(tempfile.mkdtemp()) / "test.db")  # never the real database
