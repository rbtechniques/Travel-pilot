<?php
declare(strict_types=1);

function proxyInventory(array $config, string $route, string $method): void {
    if (!preg_match('~^inventory(?:/(?:search|create|update|pause|resume|check|remove|read))?$~D',$route)) respond(404,['error'=>'invalid_request']);
    if ($method!==($route==='inventory'?'GET':'POST')) respond(405,['error'=>'method_not_allowed']);
    if (!isset($_SESSION['user_id'])) respond(401,['error'=>'sign_in_required']);
    $url=$config['inventory_url'] ?? '';
    $token=$config['inventory_token'] ?? '';
    $site=$config['inventory_site'] ?? '';
    $parts=is_string($url)?parse_url($url):false;
    if (!is_array($parts) || ($parts['scheme'] ?? '')!=='https' || empty($parts['host'])
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])
        || trim($parts['path'] ?? '','/')!=='' || !is_string($token) || !preg_match('/^[!-~]{32,256}$/D',$token)
        || !is_string($site) || !preg_match('/^[a-z0-9-]{1,50}$/D',$site)) respond(503,['error'=>'inventory_not_configured']);

    $owner=$site.':'.$_SESSION['user_id'];
    session_write_close();
    $body=$method==='POST'?input(4096):null;
    $curl=curl_init(rtrim($url,'/').'/api/'.$route);
    $raw='';
    curl_setopt_array($curl, [
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS, CURLOPT_CONNECTTIMEOUT=>5, CURLOPT_TIMEOUT=>13,
        CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$token, 'X-TravelPilot-Inventory-Owner: '.$owner, 'Content-Type: application/json'],
        CURLOPT_WRITEFUNCTION=>static function ($handle,string $chunk) use (&$raw): int {
            if (strlen($raw)+strlen($chunk)>524288) return 0;
            $raw.=$chunk;
            return strlen($chunk);
        },
    ]);
    if ($body!==null) {
        curl_setopt($curl,CURLOPT_POST,true);
        curl_setopt($curl,CURLOPT_POSTFIELDS,json_encode((object)$body));
    }
    $success=curl_exec($curl);
    $status=curl_getinfo($curl,CURLINFO_HTTP_CODE);
    unset($curl);
    $data=json_decode($raw,true);
    if (!$success || !is_array($data) || !in_array($status,[200,400,404,405,409,413,415,429,502,503],true)) respond(503,['error'=>'inventory_unavailable']);
    respond($status,$data);
}
