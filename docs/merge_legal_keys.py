# Ghép khóa đề xuất từ docs/legal-keys/*.json vào config/legal-params.json.
# Không ghi đè khóa đã có. Ghi danh sách khóa mới vào "_pending_review" để pháp chế xác nhận.
import json, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = os.path.join(ROOT, 'config', 'legal-params.json')
cfg = json.load(open(CFG, encoding='utf-8-sig'))
pending = cfg.setdefault('_pending_review', [])
seen = {p['path'] for p in pending}
added, skipped = [], []

def items(doc):
    if isinstance(doc, list): return doc
    if isinstance(doc, dict):
        for k in ('keys', 'keys_to_add'):
            if isinstance(doc.get(k), list): return doc[k]
    return []

for f in sorted(glob.glob(os.path.join(ROOT, 'docs', 'legal-keys', '*.json'))):
    mod = os.path.splitext(os.path.basename(f))[0]
    for it in items(json.load(open(f, encoding='utf-8-sig'))):
        p = it.get('path') or it.get('key')
        if not p: continue
        val = next((it[k] for k in ('default', 'value', 'proposed', 'proposed_value') if k in it), None)
        if val is None or (isinstance(val, str) and val.startswith('(')): continue   # bỏ giá trị mô tả kiểu "(mẫu trong code...)"
        parts = p.split('.')
        node = cfg
        for k in parts[:-1]:
            if not isinstance(node.get(k), dict):
                if k in node: node = None; break
                node[k] = {}
            node = node[k]
        if node is None or parts[-1] in node: skipped.append(p); continue
        node[parts[-1]] = val
        added.append(p)
        if p not in seen:
            pending.append({'path': p, 'module': mod, 'basis': it.get('basis') or it.get('source') or it.get('meaning') or it.get('note') or '',
                            'status': it.get('status') or 'chưa xác minh'})
            seen.add(p)

json.dump(cfg, open(CFG, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print('added', len(added)); print('\n'.join(added)); print('kept existing', len(skipped))
