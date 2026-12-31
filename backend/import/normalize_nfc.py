#!/usr/bin/env python3
"""NEW-124: rewrites text already stored in decomposed Unicode (NFD) as NFC. SQL cannot do this: MariaDB has no normalisation function.

    python3 backend/import/normalize_nfc.py --database jobhot            # lists what would change
    python3 backend/import/normalize_nfc.py --database jobhot --apply    # changes it (back the database up first)

Extra options go to the `mariadb` client after `--`, for example `-- -h 127.0.0.1 -u jobhot` (password: MYSQL_PWD).
Secrets and addresses of files are never read. A row whose NFC form would collide with another under a unique key is reported and left.
"""
import argparse
import re
import subprocess
import sys
import unicodedata

SKIP = re.compile(r"password|token|secret|otp|hash|p256dh|^auth$|endpoint|credential|signature|_key$|^subject$|MigrationsHistory", re.IGNORECASE)


def literal(text):
    return f"CONVERT(X'{text.encode('utf-8').hex()}' USING utf8mb4)"


def client(options):
    def run(sql):
        result = subprocess.run(
            ["mariadb", "--default-character-set=utf8mb4", "-N", "-B", *options, "-e", sql], capture_output=True, text=True, encoding="utf-8"
        )
        if result.returncode:
            raise RuntimeError(result.stderr.strip())
        return [line.split("\t") for line in result.stdout.splitlines()]

    return run


def normalise(run, database, apply, say=print):
    """Returns (rows changed or to change, rows that could not be changed)."""
    keys = {}
    for table, column in run(
        "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE "
        f"WHERE TABLE_SCHEMA = {literal(database)} AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY TABLE_NAME, ORDINAL_POSITION"
    ):
        keys.setdefault(table, []).append(column)
    columns = run(
        "SELECT c.TABLE_NAME, c.COLUMN_NAME FROM information_schema.COLUMNS c JOIN information_schema.TABLES t USING (TABLE_SCHEMA, TABLE_NAME) "
        f"WHERE c.TABLE_SCHEMA = {literal(database)} AND t.TABLE_TYPE = 'BASE TABLE' AND c.IS_GENERATED = 'NEVER' "
        "AND c.DATA_TYPE IN ('char','varchar','tinytext','text','mediumtext','longtext') ORDER BY 1, 2"
    )
    changed = failed = 0
    for table, column in columns:
        if SKIP.search(table) or SKIP.search(column) or table not in keys:
            continue
        key_hex = ", ".join(f"HEX(CAST(`{k}` AS CHAR))" for k in keys[table])
        # only rows holding a combining mark can be decomposed
        rows = run(f"SELECT {key_hex}, HEX(`{column}`) FROM `{database}`.`{table}` WHERE `{column}` REGEXP '[\\\\x{{0300}}-\\\\x{{036F}}]'")
        for row in rows:
            old = bytes.fromhex(row[-1]).decode("utf-8")
            new = unicodedata.normalize("NFC", old)
            if new == old:
                continue
            where = " AND ".join(f"CAST(`{k}` AS CHAR) = CONVERT(X'{value}' USING utf8mb4)" for k, value in zip(keys[table], row))
            label = f"{table}.{column} [{', '.join(bytes.fromhex(v).decode() for v in row[:-1])}]"
            if apply:
                try:
                    run(f"UPDATE `{database}`.`{table}` SET `{column}` = {literal(new)} WHERE {where}")
                except RuntimeError as error:
                    failed += 1
                    say(f"NOT CHANGED {label}: {error}")
                    continue
            changed += 1
            say(f"{'changed' if apply else 'would change'} {label}")
    return changed, failed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database", required=True)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("options", nargs="*", help="passed to the mariadb client")
    args = parser.parse_args(argv)
    changed, failed = normalise(client(args.options), args.database, args.apply)
    print(f"normalize_nfc: {changed} value(s) {'changed' if args.apply else 'to change'}, {failed} could not be changed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
