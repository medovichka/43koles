from __future__ import annotations

import uuid

import pytest

from app.core.errors import AppError
from app.modules.results.csv_import import decode_csv, detect_delimiter, parse_csv, parse_time_ms, validate_for_kind
from app.modules.results.matching import RegCandidate, match_rows, name_key, name_score, resolve_distance
from app.modules.results.ranking import RankInput, assign_ranks, credited

D1, D2 = uuid.uuid4(), uuid.uuid4()


def reg(name, bib=None, dist=D1):
    return RegCandidate(uuid.uuid4(), uuid.uuid4(), bib, name, dist, "100 км" if dist == D1 else "50 км")


@pytest.mark.parametrize("raw,ms", [("1:23:45.6", 5025600), ("23:45", 1425000), ("83:45,12", 5025120), ("0:59:59.999", 3599999), ("1:75:00", None), ("1:23:61", None), ("abc", None), ("", None), (None, None)])
def test_parse_time(raw, ms):
    assert parse_time_ms(raw) == ms


def test_encodings_and_delimiters():
    assert decode_csv("№;ФИО\n1;Иванов".encode("utf-8-sig")).startswith("№")
    assert decode_csv("№;ФИО\n1;Иванов".encode("cp1251")).startswith("№")
    assert detect_delimiter("a;b;c") == ";" and detect_delimiter("a,b,c") == "," and detect_delimiter("a\tb") == "\t" and detect_delimiter("abc") == ";"
    with pytest.raises(AppError):
        decode_csv(b"\xff\xfe\x00\x81\x8d\x98" * 3 + b"\x98\x81")


def test_parse_csv_russian_headers_statuses_and_splits():
    csv = ("№;ФИО;Дистанция;Пол;Категория;Статус;Время;КП1;КП2\n"
           "7;Иванов Иван;100 км;М;M30;финиш;3:10:05.3;1:02:00;2:05:10\n"
           "8;Петрова Анна;100 км;Ж;;DNF;;0:59:00;\n"
           "9;Сидоров Пётр;100 км;м;;;3:30:00;;\n"
           ";;;;;;;;\n").encode("utf-8-sig")
    p = parse_csv(csv)
    assert len(p.rows) == 3
    a, b, c = p.rows
    assert (a.bib, a.name, a.gender, a.status, a.finish_time_ms) == (7, "Иванов Иван", "m", "finished", 11405300)
    assert [s["name"] for s in a.splits] == ["КП1", "КП2"] and a.splits[1]["time_ms"] == 7510000
    assert (b.status, b.gender, b.finish_time_ms) == ("dnf", "f", None) and len(b.splits) == 1
    assert c.status == "finished" and c.finish_time_ms == 12600000          # статус не указан, но время есть
    assert not a.errors and not b.errors


def test_parse_csv_english_headers_and_errors():
    p = parse_csv(b"bib,name,time,status,gender\n1,John Doe,1:00:00,finished,male\n2,,,xxx,?\n3,Max,12:99,dnf,\n")
    r1, r2, r3 = p.rows
    assert not r1.errors and r1.gender == "m"
    assert any("статус" in e for e in r2.errors) and any("пол" in e for e in r2.errors)
    assert any("время" in e for e in r3.errors)


def test_parse_csv_structural_errors():
    for bad in (b"onlyheader\n", b"a;b\n1;2\n", b"", b"x;y\n"):
        with pytest.raises(AppError) as e:
            parse_csv(bad)
        assert e.value.code == "invalid_csv"
    p = parse_csv("name;time\nА;1:00:00\n".encode())
    assert p.unknown_columns == []
    assert parse_csv("name;time;комментарий\nА;1:00:00;ок\n".encode()).unknown_columns == ["комментарий"]


def test_validate_for_kind():
    rows = parse_csv(b"name,status\nA,finished\nB,dnf\n").rows
    validate_for_kind(rows, "ranked")
    assert rows[0].errors and not rows[1].errors
    rows2 = parse_csv(b"name,status\nA,finished\n").rows
    validate_for_kind(rows2, "participation")
    assert not rows2[0].errors


def test_name_scoring_is_order_and_case_insensitive():
    assert name_key("Иванов  Иван.") == name_key("иван ИВАНОВ")
    assert name_score("Иванов Иван", "Иван Иванов") == 1.0
    assert name_score("Иванов Иван", "Иванов Иван Петрович") == 0.95
    assert name_score("Иванов", "Иванов Иван") == 0.0                      # одно слово — недостаточно для вложения
    assert name_score("Иванов Иван", "Петров Пётр") < 0.6
    assert name_score("Щербаков Алёна", "Щербаков Алена") == 1.0           # ё/е
    assert name_score("Смирнов Алексей", "Смирнов Алексей") == 1.0 and name_score("", "x") == 0.0


def test_matching_priority_and_uniqueness():
    ivan, petr, anna = reg("Иванов Иван", bib=7), reg("Петров Пётр"), reg("Смирнова Анна")
    rows = parse_csv("№;ФИО;Время\n7;Ivan I.;1:00:00\n;Пётр Петров;1:01:00\n;Смирнова Анна;1:02:00\n;Смирнова Анна;1:03:00\n;Неизвестный Человек;1:04:00\n".encode()).rows
    ms = match_rows(rows, [ivan, petr, anna], {D1: "100 км"})
    by = {m.row: m for m in ms}
    assert by[1].registration_id == ivan.id and by[1].method == "bib"        # номер важнее имени (имя в файле написано иначе)
    assert by[2].registration_id == petr.id and by[2].method == "name"       # порядок слов не важен
    assert by[3].registration_id == anna.id
    assert by[4].registration_id is None and by[4].distance_id == D1          # заявка уже использована → без заявки, дистанция единственная
    assert by[5].registration_id is None and by[5].method is None


def test_fuzzy_match_and_distance_constraint():
    a1, a2 = reg("Кузнецов Дмитрий", dist=D1), reg("Кузнецов Дмитрий", dist=D2)
    rows = parse_csv("ФИО;Дистанция;Время\nКузнецов Дмитрий;50 км;1:00:00\n".encode()).rows
    m = match_rows(rows, [a1, a2], {D1: "100 км", D2: "50 км"})[0]
    assert m.registration_id == a2.id and m.distance_id == D2                  # дистанция из файла отсекает тёзку с другой дистанции
    typo = parse_csv("ФИО;Время\nКузнецов Дмитри;1:00:00\n".encode()).rows
    fm = match_rows(typo, [a1], {D1: "100 км"})[0]
    assert fm.method == "fuzzy" and 0.86 <= fm.score < 1
    far = parse_csv("ФИО;Время\nКузнецов Сергей;1:00:00\n".encode()).rows
    assert match_rows(far, [a1], {D1: "100 км"})[0].registration_id is None


def test_resolve_distance():
    d = {D1: "100 км", D2: "50 км"}
    assert resolve_distance("50 КМ", d) == D2 and resolve_distance("200 км", d) is None
    assert resolve_distance(None, d) is None and resolve_distance(None, {D1: "x"}) == D1


def test_ranking_ranked_with_ties_and_gender():
    items = [RankInput(1, D1, "m", "finished", 3_600_000, 5, "Б"), RankInput(2, D1, "f", "finished", 3_500_000, 6, "А"), RankInput(3, D1, "m", "finished", 3_600_000, 3, "В"),
             RankInput(4, D1, "m", "dnf", None, 9, "Г"), RankInput(5, D2, "m", "finished", 9_000_000, 1, "Д"), RankInput(6, D1, None, "finished", 4_000_000, 2, "Е")]
    r = assign_ranks(items, "ranked")
    assert r[2] == (1, 1) and r[3] == (2, 1) and r[1] == (3, 2)             # ничья по времени → по номеру (3 раньше 5)
    assert r[6] == (4, None) and r[4] == (None, None) and r[5] == (1, 1)      # места считаются отдельно по дистанциям
    assert len({v[0] for k, v in r.items() if k in (1, 2, 3, 6)}) == 4         # уникальность мест внутри дистанции
    assert all(v == (None, None) for v in assign_ranks(items, "pass_fail").values())
    assert all(v == (None, None) for v in assign_ranks(items, "participation").values())


def test_credited_only_for_finish():
    assert credited("finished", 100.0, 1250) == (100.0, 1250) and credited("finished", 50.123, None) == (50.12, 0)
    assert credited("dnf", 100.0, 1250) == (None, None) and credited("finished", None, 10) == (None, None)
