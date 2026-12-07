<?php
// Bind only to 127.0.0.1. This router never falls through to project HTTP routes.
if (PHP_SAPI !== 'cli-server') {
    http_response_code(404);
    exit;
}
if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/profile') {
    http_response_code(404);
    exit;
}
$scenarios = ['broad' => [1, 21], 'restricted-small' => [42, 46]];
$scenario = $_GET['scenario'] ?? '';
if (!isset($scenarios[$scenario])) {
    http_response_code(400);
    exit;
}
define('FR_PROFILE_HTTP', true);
[$uid, $cid] = $scenarios[$scenario];
$argv = [__FILE__, dirname(__DIR__) . '/tmp/flow-review-diagnostic', 'run', (string)$uid, (string)$cid, 'http-' . $scenario];
require __DIR__ . '/flow_review_profile.php';
