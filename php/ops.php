<?php
declare(strict_types=1);

function proxyOps(array $config, string $route, string $method): void {
    if (!preg_match('~^ops(?:/(?:quote|disruption|rules|gate|decide|outcome|baseline|monitor|unmonitor))?$~D',$route)) respond(404,['error'=>'invalid_request']);
    if ($method!==($route==='ops'?'GET':'POST')) respond(405,['error'=>'method_not_allowed']);
    if (!isset($_SESSION['user_id'],$_SESSION['email'])) respond(401,['error'=>'sign_in_required']);
    $url=$config['ops_url'] ?? '';
    $token=$config['ops_token'] ?? '';
    $parts=is_string($url)?parse_url($url):false;
    if (!is_array($parts) || ($parts['scheme'] ?? '')!=='https' || empty($parts['host'])
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])
        || trim($parts['path'] ?? '','/')!=='' || !is_string($token) || !preg_match('/^[!-~]{32,256}$/D',$token))
        respond(503,['error'=>'ops_not_configured']);
    $code=$_SERVER['HTTP_X_TRAVELPILOT_OPS_CODE'] ?? '';
    if (!is_string($code) || !preg_match('/^[!-~]{32,256}$/D',$code)) respond(403,['error'=>'ops_access_denied']);
    $email=$_SESSION['email'];
    session_write_close();
    $body=$method==='POST'?input(4096):null;
    $curl=curl_init(rtrim($url,'/').'/api/'.$route);
    $raw='';
    curl_setopt_array($curl,[
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS, CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>19,
        CURLOPT_HTTPHEADER=>['X-TravelPilot-Ops-Bridge: '.$token, 'X-TravelPilot-Ops-Email: '.$email, 'X-TravelPilot-Ops-Code: '.$code, 'Content-Type: application/json'],
        CURLOPT_WRITEFUNCTION=>static function ($handle,string $chunk) use (&$raw): int {
            if (strlen($raw)+strlen($chunk)>2097152) return 0;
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
    if (!$success || !is_array($data) || !in_array($status,[200,400,401,403,404,405,409,413,415,429,503],true))
        respond(503,['error'=>'ops_unavailable']);
    respond($status,$data);
}
