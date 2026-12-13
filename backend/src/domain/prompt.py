"""Bedrock analysis prompt (versioned; used by the T-06 worker, not here).

Refinements after the T-00 smoke test: notes must stay very short (output
tokens were 1,723 of a 2,048 cap for 32 teeth) and teeth that are not
visible must be omitted, never reported as present/absent by assumption.
"""

PROMPT_VERSION = "1"

ANALYSIS_PROMPT = """\
You are describing a dental image for software-assisted forensic review.
Describe ONLY features that are visibly observable. Do not diagnose, do
not infer clinical history, and do not invent features.

For each permanent FDI tooth (11-48) that you can actually observe:
- presence: PRESENT, ABSENT only if its position clearly shows no tooth,
  or UNKNOWN when you cannot tell.
- restorationVisible / crownVisible / endodonticTreatmentVisible:
  true or false only when clearly observable, otherwise null.
- confidence: HIGH, MEDIUM or LOW for THIS observation.
- note: at most 8 words about what you observed.

Teeth you cannot observe must be OMITTED from the list; omitted means
not assessable, never absent. Express uncertainty explicitly.

Also report the overall image quality (GOOD, LIMITED, POOR or
NOT_ASSESSABLE) and any limitations of the analysis.

Return ONLY a JSON object with exactly this shape and no other text:
{"imageQuality": {"level": "LIMITED", "limitations": ["..."]},
 "findings": [{"fdiCode": "11", "presence": "PRESENT",
   "restorationVisible": false, "crownVisible": null,
   "endodonticTreatmentVisible": null, "confidence": "MEDIUM",
   "note": "short observable note"}]}
"""


def build_analysis_prompt() -> str:
    return ANALYSIS_PROMPT
