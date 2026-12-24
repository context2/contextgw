---
name: pdf-forms
description: Fill PDF forms from structured data and check the result. Use when the user sends a PDF form and the values to put in it.
license: MIT
compatibility: Needs Python 3.11 and the pypdf package.
metadata:
  version: "1.2.0"
allowed-tools: Bash(python:*) Read
---

# PDF forms

Fill the fields of a PDF form from a JSON file, then check that every field has a value.

## Steps

1. Read the form with `scripts/fill.py --list form.pdf` to see its fields.
2. Build a JSON file that maps field names to values.
3. Run `python scripts/fill.py form.pdf values.json out.pdf`.
4. Open the result and confirm each value sits in the right field.

See `reference.md` for field types. Install the one dependency with `pip install pypdf==4.2.0`.
The pypdf manual is at https://pypdf.readthedocs.io/ if you need more detail.
