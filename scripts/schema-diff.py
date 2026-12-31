#!/usr/bin/env python3
"""PRAC-22: compares the tables of two local MariaDB databases (columns, indexes, foreign keys, checks). Exit 0 = the same.

Usage: python3 scripts/schema-diff.py jobhot jobhot_ef
The legacy tables no entity maps, and the two migration-history tables, are not compared.
"""
import subprocess
import sys

IGNORED = {"otp_tokens", "talent_pool", "schema_migrations", "__EFMigrationsHistory"}


def rows(database: str, query: str) -> list[list[str]]:
    result = subprocess.run(["mariadb", "-uroot", "-N", "-B", "-e", query.format(db=database)], capture_output=True, text=True, check=True)
    return [line.split("\t") for line in result.stdout.splitlines() if line]


def describe(database: str) -> set[tuple[str, ...]]:
    found = set()
    queries = {
        "table": "select table_name, table_collation from information_schema.tables where table_schema='{db}'",
        "column": "select table_name, column_name, column_type, is_nullable, ifnull(column_default,'NULL'), extra, ifnull(generation_expression,'NULL'), ifnull(collation_name,'NULL') from information_schema.columns where table_schema='{db}'",
        "index": "select table_name, index_name, non_unique, group_concat(column_name order by seq_in_index) from information_schema.statistics where table_schema='{db}' group by 1,2,3",
        "foreign key": "select k.table_name, k.constraint_name, group_concat(k.column_name order by k.ordinal_position), k.referenced_table_name, r.delete_rule from information_schema.key_column_usage k join information_schema.referential_constraints r on r.constraint_schema=k.table_schema and r.constraint_name=k.constraint_name and r.table_name=k.table_name where k.table_schema='{db}' and k.referenced_table_name is not null group by 1,2,4,5",
        "check": "select table_name, constraint_name, check_clause from information_schema.check_constraints where constraint_schema='{db}'",
    }
    for kind, query in queries.items():
        found.update((kind, *row) for row in rows(database, query) if row[0] not in IGNORED)
    return found


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    left, right = sys.argv[1:]
    a, b = describe(left), describe(right)
    if not a or not b:
        print(f"no tables found in {left if not a else right}")
        return 1
    for name, only in ((left, a - b), (right, b - a)):
        for item in sorted(only):
            print(f"only in {name}: " + " | ".join(item))
    print(f"{len(a ^ b)} difference(s), {len(a & b)} item(s) the same")
    return 1 if a ^ b else 0


if __name__ == "__main__":
    sys.exit(main())
