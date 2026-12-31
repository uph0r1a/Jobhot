#!/usr/bin/env python3
"""NEW-154 / NEW-202: structural check of TODO.md, TEST.md and COMPLETE.md.

Fails on: a duplicate ID inside a tracker's canonical list, an ID in two trackers, a TEST checklist ID without a detail row
(or the reverse), a TODO/COMPLETE/TEST header count that differs from the rows. It checks structure only; it does not
prove that a row's code works. Usage: python3 scripts/check-trackers.py
"""
import re, sys, os, collections

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ID = r'`([A-Z]+-\d+[a-z]?)`'


def read(name):
    return open(name, encoding='utf8').read().split('\n')


def numbered(lines, stop=r'^# Appendix'):
    """IDs of the numbered rows `| n | `ID` |` per `## ` section, ignoring appendices."""
    out, sec = [], None
    for l in lines:
        if re.match(stop, l):
            break
        if l.startswith('## '):
            sec = l
        m = re.match(r'^\|\s*\d+\s*\|\s*' + ID, l)
        if m:
            out.append((sec, m.group(1)))
    return out


errors = []
todo, test, comp = read('TODO.md'), read('TEST.md'), read('COMPLETE.md')
t, c = numbered(todo), numbered(comp)

# TEST: checklist rows (`| [ ] | `ID` |`) and detail rows (after "## Item details")
cut = next(i for i, l in enumerate(test) if l.startswith('## Item details'))
checklist = [m.group(1) for l in test[:cut] if (m := re.match(r'^\|\s*\[[ xX]\]\s*\|\s*' + ID, l))]
details = [m.group(1) for l in test[cut:] if (m := re.match(r'^\|\s*\d+\s*\|\s*' + ID, l))]

for label, ids in (('TODO', [i for _, i in t]), ('COMPLETE', [i for _, i in c]), ('TEST checklist', checklist), ('TEST details', details)):
    for k, n in collections.Counter(ids).items():
        if n > 1:
            errors.append(f'{label}: {k} appears {n} times')
S = {'TODO': {i for _, i in t}, 'TEST': set(checklist), 'COMPLETE': {i for _, i in c}}
for a, b in (('TODO', 'TEST'), ('TODO', 'COMPLETE'), ('TEST', 'COMPLETE')):
    for k in sorted(S[a] & S[b]):
        errors.append(f'{k} is in both {a} and {b}')
for k in sorted(set(checklist) ^ set(details)):
    errors.append(f'TEST: {k} is in only one of the checklist and the details')

# header counts
joined = '\n'.join(todo)
m = re.search(r'\| \*\*Total open\*\* \| \*\*(\d+)\*\* \|', joined)
if not m or int(m.group(1)) != len(t):
    errors.append(f'TODO header says {m.group(1) if m else "?"} open, rows are {len(t)}')
per = collections.Counter(s for s, _ in t)
glance = re.findall(r'^\| \[[^\]]+\]\(#\w+\) \| (\d+) \|$', joined, re.M)
# Every numbered category counts, also an empty one (the last Migration row left on 2026-12-25).
rows = [per[l] for l in todo if re.match(r'^## \d+\. ', l)]
if [int(x) for x in glance] != rows:
    errors.append(f'TODO "at a glance" table {glance} differs from the section rows {rows}')
m = re.search(r'Completed and moved to `COMPLETE.md`: \*\*(\d+)\*\* items\. .*?\(`TEST.md`\): \*\*(\d+)\*\*', joined)
if not m or (int(m.group(1)), int(m.group(2))) != (len(c), len(set(checklist))):
    errors.append(f'TODO header says COMPLETE {m.group(1) if m else "?"} / TEST {m.group(2) if m else "?"}; rows are {len(c)} / {len(set(checklist))}')
m = next((re.search(r'\*\*(\d+)\*\*', l) for l in comp if l.startswith('| **Total**')), None)
if not m or int(m.group(1)) != len(c):
    errors.append(f'COMPLETE header says {m.group(1) if m else "?"}, rows are {len(c)}')
m = next((re.search(r'\*\*(\d+)\*\*', l) for l in test if l.startswith('| **Total**')), None)
if not m or int(m.group(1)) != len(set(checklist)):
    errors.append(f'TEST header says {m.group(1) if m else "?"}, rows are {len(set(checklist))}')

print(f'TODO {len(t)}  TEST {len(set(checklist))}  COMPLETE {len(c)}')
for e in errors:
    print('FAIL', e)
sys.exit(1 if errors else 0)
