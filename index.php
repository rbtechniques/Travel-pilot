<?php
// InfinityFree serves this entry point; the Node server continues to serve index.html.
header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
header('Cross-Origin-Opener-Policy: same-origin');
$html = file_get_contents(__DIR__ . '/index.html');
echo str_replace('</head>', '<script>window.TRAVELPILOT_PHP=true;</script></head>', $html);
