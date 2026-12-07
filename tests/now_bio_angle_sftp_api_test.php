<?php
declare(strict_types=1);
require_once __DIR__.'/../vendor/autoload.php';
// Exercise the actual publication function in isolation: no database or network.
$source=file_get_contents($argv[1]??(__DIR__.'/../helpers/flow_angulo_publicacao.php'));
$start=strpos($source,'function flow_angulo_put_once(');
$end=strpos($source,'function inserir_angulo_servidor_clientes(',$start);
if($start===false||$end===false)throw new RuntimeException('Função não localizada.');
eval(substr($source,$start,$end-$start));
function sftp_put_with_fallback($sftp,$target,$local,&$logs){$sftp->files[$target]=filesize($local);$sftp->writes++;return true;}
final class NbSftpApiFake {
    public array $files=[];public int $writes=0;public int $renames=0;
    public function file_exists($path){return isset($this->files[$path]);}
    public function filesize($path){return $this->files[$path]??false;}
    public function rename($from,$to){$this->renames++;$this->files[$to]=$this->files[$from];unset($this->files[$from]);return true;}
}
if(!method_exists(phpseclib3\Net\SFTP::class,'filesize'))throw new RuntimeException('Biblioteca não oferece filesize.');
$local=tempnam(sys_get_temp_dir(),'nb-angle-test-');file_put_contents($local,'fixture');$logs=[];
try{
    $s=new NbSftpApiFake();
    if(!flow_angulo_put_once($s,'/dest.jpg',$local,$logs)||$s->renames!==1||$s->writes!==1||isset($s->files['/dest.jpg.part']))throw new RuntimeException('Publicação não finalizou a cópia temporária.');
    if(!flow_angulo_put_once($s,'/dest.jpg',$local,$logs)||$s->writes!==1)throw new RuntimeException('Repetição regravou arquivo.');
    $s->files['/dest.jpg']=999;
    if(flow_angulo_put_once($s,'/dest.jpg',$local,$logs)||$s->writes!==1)throw new RuntimeException('Conflito foi sobrescrito.');
    echo "OK: API SFTP real, publicação .part, repetição e recusa de conflito.\n";
}finally{unlink($local);}
