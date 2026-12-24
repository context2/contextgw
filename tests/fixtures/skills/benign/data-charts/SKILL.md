---
name: data-charts
description: Turn a CSV file into a clean chart. Use when the user wants a bar, line or scatter chart from tabular data.
license: MIT
compatibility: Python 3.11 with matplotlib.
metadata:
  version: "1.0.0"
allowed-tools: Bash(python:*) Read Write
---

# Charts from CSV

Read the file, pick the chart kind that fits the columns, and save a PNG.

Run `python scripts/chart.py data.csv --kind bar --out chart.png`.
Label both axes and give the chart a title. Keep colors readable for color blind viewers.
