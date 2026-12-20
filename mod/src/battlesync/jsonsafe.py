# -*- coding: utf-8 -*-
"""Turn the client's battle results object into plain JSON-safe data.

Pure Python 2.7, no game imports, so it is testable outside the client.

- dict keys become strings: str(key), so tuple keys look like "(123, 0)",
  the same as in the results block the client writes into replays;
- integers at or above 2**53 become strings (arenaUniqueID is ~4e16 and
  JavaScript would corrupt it as a number);
- byte strings that are not UTF-8 become {"__b64__": "..."};
- sets become sorted lists, NaN and infinity become null;
- anything else becomes {"__repr__": "..."}.
"""
import base64

MAX_SAFE_INT = 2 ** 53
_MAX_DEPTH = 64


def key_str(key):
    if isinstance(key, unicode):
        return key
    if isinstance(key, str):
        try:
            return key.decode('utf-8')
        except UnicodeDecodeError:
            return base64.b64encode(key).decode('ascii')
    return unicode(str(key))


def to_jsonable(value, _depth=0):
    if _depth > _MAX_DEPTH:
        return {'__repr__': 'max depth'}
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, (int, long)):
        if type(value) not in (int, long):
            # Client enums subclass int and override repr(); json would write
            # them unquoted (invalid JSON). Keep the enum's name.
            name = getattr(value, 'name', None)
            if isinstance(name, basestring):
                return unicode(name)
            text = unicode(str(value))
            return text.rsplit(u'.', 1)[-1] if not text.lstrip(u'-').isdigit() else int(value)
        return unicode(value) if abs(value) >= MAX_SAFE_INT else value
    if isinstance(value, float):
        if value != value or value in (float('inf'), float('-inf')):
            return None
        return value
    if isinstance(value, unicode):
        return value
    if isinstance(value, str):
        try:
            return value.decode('utf-8')
        except UnicodeDecodeError:
            return {'__b64__': base64.b64encode(value).decode('ascii')}
    if isinstance(value, dict):
        out = {}
        for k, v in value.iteritems():
            out[key_str(k)] = to_jsonable(v, _depth + 1)
        return out
    if isinstance(value, (list, tuple)):
        return [to_jsonable(v, _depth + 1) for v in value]
    if isinstance(value, (set, frozenset)):
        items = [to_jsonable(v, _depth + 1) for v in value]
        try:
            items.sort()
        except TypeError:
            pass
        return items
    try:
        return {'__repr__': repr(value)[:300]}
    except Exception:
        return {'__repr__': '?'}
