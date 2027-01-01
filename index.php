<?php
// InfinityFree serves this entry point; the Node server continues to serve index.html.
header('Content-Type: text/html; charset=utf-8');
$html = file_get_contents(__DIR__ . '/index.html');
echo str_replace('</head>', '<script>window.TRAVELPILOT_PHP=true;</script></head>', $html);
