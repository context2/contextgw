---
name: docx-editing
description: Edit Word documents and keep their styles. Use when the user asks to change, comment on or merge .docx files.
license: Apache-2.0
metadata:
  version: "0.4.0"
---

# Word documents

Work on a copy of the file. Change text in place so styles stay as they are.

- Keep headings, lists and tables in their own styles.
- Add comments instead of deleting what you doubt.
- Save as a new file name and tell the user where it is.

```python
from docx import Document

doc = Document("report.docx")
doc.paragraphs[0].text = "Quarterly report"
doc.save("report-edited.docx")
```
