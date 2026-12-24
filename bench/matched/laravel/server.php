<?php
require __DIR__.'/vendor/autoload.php';
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;

$app = new Application(__DIR__);
$router = $app['router'];
$db = new SQLite3(getenv('BENCH_DB'));
$db->enableExceptions(true);
$db->exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
$pages = (int)getenv('RAIN_SQLITE_CHECKPOINT_PAGES');
$db->exec("PRAGMA wal_autocheckpoint=$pages");
if ($db->querySingle("PRAGMA wal_autocheckpoint") !== $pages) throw new RuntimeException("Checkpoint setting failed");
$router->get('/messages', function () use ($db) {
    $rows = [];
    $result = $db->query('SELECT * FROM messages ORDER BY id LIMIT 100');
    while ($row = $result->fetchArray(SQLITE3_ASSOC)) $rows[] = $row;
    return new JsonResponse($rows);
});
$router->post('/messages', function (Request $req) use ($db) {
    $body = $req->json('body');
    $stmt = $db->prepare('INSERT INTO messages(body) VALUES(?)');
    $stmt->bindValue(1, $body, SQLITE3_TEXT);
    $stmt->execute();
    return new JsonResponse(['id'=>$db->lastInsertRowID(), 'body'=>$body], 201);
});
$server = new Swoole\Http\Server('127.0.0.1', 3000, SWOOLE_BASE);
$server->set(['worker_num'=>1, 'enable_coroutine'=>false]);
$server->on('request', function ($incoming, $out) use ($router, $app) {
    $req = Request::create($incoming->server['request_uri'], $incoming->server['request_method'], [], [], [],
        ['CONTENT_TYPE'=>'application/json'], $incoming->rawContent());
    $app->instance('request', $req);
    $result = $router->dispatch($req);
    $out->status($result->getStatusCode());
    $out->header('Content-Type','application/json');
    $out->end($result->getContent());
});
$server->start();
