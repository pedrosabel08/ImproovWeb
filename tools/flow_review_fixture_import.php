<?php
if (PHP_SAPI !== 'cli') exit;
// Deliberately hard-coded local endpoint: this script cannot import into production.
$c = new mysqli('127.0.0.1', 'root', '', '', 13317);
$c->set_charset('utf8mb4');
$c->query('CREATE DATABASE IF NOT EXISTS flow_review_fixture CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
$c->select_db('flow_review_fixture');
$c->query('SET FOREIGN_KEY_CHECKS=0');
$c->query("SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'");
$f = gzopen($argv[1], 'rb');
$n = 0;
while (!gzeof($f)) {
    $sql = trim(gzgets($f));
    if ($sql === '') continue;
    $sql = str_replace('utf8mb4_0900_ai_ci', 'utf8mb4_unicode_ci', $sql);
    if (str_starts_with($sql, 'CREATE TABLE')) {
        $c->commit();
        $c->query('DROP TABLE IF EXISTS ' . preg_replace('/^CREATE TABLE\s+(`[^`]+`).*/s', '$1', $sql));
    }
    try {
        $c->query($sql);
    } catch (Throwable $e) {
        throw new RuntimeException('Fixture line ' . ($n + 1) . ': ' . $e->getMessage());
    }
    $n++;
    if (str_starts_with($sql, 'CREATE TABLE')) $c->begin_transaction();
}
$c->commit();
gzclose($f);
echo json_encode(['local_import_statements' => $n]);
