"""Compatibility guard for legacy productive readers after technical render isolation."""


def production_filter(cursor, alias=""):
    # Existing installations keep their original SQL until the controlled migration.
    if alias not in {"", "r."}:
        raise ValueError("Unsupported render alias")
    cursor.execute(
        "SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() "
        "AND TABLE_NAME='render_alta' AND COLUMN_NAME='finalidade'"
    )
    return " AND " + alias + "finalidade='PRODUCAO'" if cursor.fetchone() else ""
