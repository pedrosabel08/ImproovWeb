<?php

/** Versioned, idempotent extraction of the former Flow Review runtime migration. */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if (!in_array('--apply', $argv, true)) {
    fwrite(STDERR, "Usage: php sql/2026-12-07_flow_review_schema.php --apply\nRun before publishing the dependent endpoint. Requires an explicitly authorized deployment.\n");
    exit(2);
}
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../FlowReview/approval_media_schema.php';
require_once __DIR__ . '/../FlowReview/pdf_approval_helpers.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$conn = improov_db_connect();
fr_approval_media_ensure_schema($conn);
if (!pdf_approval_ensure_schema($conn)) throw new RuntimeException('PDF schema migration failed');
$conn->close();
echo "Flow Review schema/media migration complete. Safe to rerun.\n";
