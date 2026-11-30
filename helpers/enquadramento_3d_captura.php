<?php
require_once __DIR__.'/enquadramento_3d_helper.php';

function enq_media_dir(int $obra,int $id): string {
    $public=realpath(($_SERVER['DOCUMENT_ROOT'] ?? '') ?: dirname(__DIR__,2));
    $root=improov_env('FLOW_PHOTO_STORAGE_ROOT',dirname($public).'/flow-private/enquadramentos-3d');
    if (!is_dir($root) && !mkdir($root,0750,true) && !is_dir($root)) throw new RuntimeException('Armazenamento privado indisponível.',503);
    $real=realpath($root);
    foreach ([$public,realpath(__DIR__.'/..')] as $dir) {
        $base=strtolower(str_replace('\\','/',$dir)).'/';
        if (str_starts_with(strtolower(str_replace('\\','/',$real)).'/',$base)) throw new RuntimeException('Configure o armazenamento fora da raiz pública.',503);
    }
    return $real."/$obra/$id";
}
function enq_prepare_capture(?array $file): array {
    if (!$file || $file['error']!==UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name']) || $file['size']>8388608)
        throw new InvalidArgumentException('Envie uma captura JPEG de até 8 MB.');
    $info=@getimagesize($file['tmp_name']);
    if (!$info || $info[2]!==IMAGETYPE_JPEG || max($info[0],$info[1])!==2048 || min($info[0],$info[1])<1)
        throw new InvalidArgumentException('Dimensões ou formato da captura inválidos.');
    if (!extension_loaded('gd')) throw new RuntimeException('Processamento de imagens indisponível.',503);
    return ['file'=>$file['tmp_name'],'width'=>$info[0],'height'=>$info[1],'hash'=>hash_file('sha256',$file['tmp_name'])];
}
function enq_capture_path(int $obra,int $id,string $hash,string $kind='captura'): string {
    if (!preg_match('/^[a-f0-9]{64}$/D',$hash)) throw new RuntimeException('Captura indisponível.',404);
    return enq_media_dir($obra,$id).'/'.$hash."-$kind.jpg";
}
function enq_store_capture(int $obra,int $id,array $media,float $aspect): array {
    $temporaries=[];$created=[];
    try {
        if (abs($media['width']-$media['height']*$aspect)>max(1,$aspect)) throw new InvalidArgumentException('A captura não corresponde ao recorte registrado.');
        $dir=enq_media_dir($obra,$id);
        if (!is_dir($dir) && !mkdir($dir,0750,true) && !is_dir($dir)) throw new RuntimeException('Pasta de captura indisponível.',503);
        $image=imagecreatefromjpeg($media['file']);if (!$image) throw new InvalidArgumentException('Falha ao ler a captura.');
        $scale=320/max($media['width'],$media['height']);
        $thumb=imagescale($image,max(1,(int)round($media['width']*$scale)),max(1,(int)round($media['height']*$scale)),IMG_BICUBIC);
        foreach (['captura'=>$image,'miniatura'=>$thumb] as $kind=>$source) {
            $dest=enq_capture_path($obra,$id,$media['hash'],$kind);
            if (is_file($dest)) continue;
            $temp=tempnam($dir,'part-');
            if (!$temp) throw new RuntimeException('Falha ao preparar a captura.',503);
            $temporaries[]=$temp;
            if (!$source || !imagejpeg($source,$temp,90) || !filesize($temp) || !rename($temp,$dest)) throw new RuntimeException('Falha ao gravar a captura. Tente novamente.',503);
            $created[]=$dest;
        }
        return $created;
    } catch (Throwable $error) {
        foreach ($created as $path) if (is_file($path)) unlink($path);
        throw $error;
    } finally {foreach($temporaries as $temp) if(is_file($temp)) unlink($temp);}
}
function enq_stream(mysqli $c,int $obra,array $in): never {
    $id=(int)($in['id']??0);
    $row=mp_row($c,'SELECT captura FROM imagem_enquadramentos_3d WHERE obra_id=? AND id=? AND excluido_em IS NULL','ii',[$obra,$id]);
    if (empty($row['captura'])) throw new RuntimeException('Captura indisponível.',404);
    $kind=($in['tipo']??'')==='miniatura'?'miniatura':'captura';
    $path=enq_capture_path($obra,$id,$row['captura'],$kind);
    if(!is_file($path))throw new RuntimeException('Arquivo indisponível.',404);
    header('Content-Type: image/jpeg');header('Cache-Control: private, no-cache');
    header('Content-Length: '.filesize($path));readfile($path);exit;
}
