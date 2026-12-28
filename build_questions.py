"""Run python build_questions.py after updating the workbook (requires openpyxl)."""
import json
from pathlib import Path
from openpyxl import load_workbook

root = Path(__file__).resolve().parent
data = root / 'data'
book = load_workbook(data / '통합연표_전체6592건_설명완성.xlsx', read_only=True, data_only=True)
images = {p.name for p in (root / 'images').glob('*.jpg')}
questions, explanations = [], {}

def priority(row):
    for cell in row[:9]:
        if not cell.fill:
            continue
        color = cell.fill.fgColor
        if color.type != 'rgb':
            continue
        rgb = color.rgb[-6:]
        r, g, b = bytes.fromhex(rgb)
        if rgb == '92D050':
            return 'green'
        if r > 200 and g < 85 and b < 85:
            return 'red'
        if r > 200 and g > 200 and b < 100:
            return 'yellow'
    return 'none'

for row in book.worksheets[0].iter_rows(min_row=2):
    if not any(c.value for c in row):
        continue
    year, word, region, event, description, image, _, category, seq = (
        str(c.value or '').strip() for c in row[:9])
    number = int(seq.removeprefix('순서')) + 1
    if not (event and description and int(year)) or number in explanations:
        raise ValueError(seq)
    q = dict(id=number, year=int(year), mnemonic=word or '-', region=region or '통합사',
             event=event, category=category, tier=priority(row))
    if image in images:
        q['image'] = image
    questions.append(q)
    explanations[number] = description
book.close()
questions.sort(key=lambda q: q['id'])
if not questions or any(q['id'] != i for i, q in enumerate(questions, 2)):
    raise ValueError('Check sequence numbers')
for name, content in [('questions',questions), ('explanations',explanations)]:
    (data / (name+'.json')).write_text(json.dumps(content,ensure_ascii=False,separators=(',',':')),encoding='utf8')
print(len(questions), 'questions,',sum('image' in q for q in questions),'with images')
