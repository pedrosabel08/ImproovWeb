<?php
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('FLOW_UPLOAD_WORKER_LIBRARY', true);
require __DIR__ . '/../../scripts/upload_worker.php';
require __DIR__ . '/../../helpers/render_ef_complementos_helper.php';

function verify($value, string $message): void { if (!$value) throw new RuntimeException($message); echo "PASS $message\n"; }
function blocked(callable $fn, string $message): void { try { $fn(); } catch (RuntimeException $e) { verify(true, $message); return; } throw new RuntimeException('Expected block: '.$message); }
class MemoryNAS {
    public array $files = []; public bool $renameFails = false; public bool $redirect = false;
    function realpath($p) { return $this->redirect ? '/unauthorized' : $p; }
    function is_dir($p) { return true; }
    function file_exists($p) { return isset($this->files[$p]); }
    function get($p, $dest) {
        if (!isset($this->files[$p])) return false;
        if (is_callable($dest)) $dest($this->files[$p]); else file_put_contents($dest, $this->files[$p]);
        return true;
    }
    function rename($a, $b) { if ($this->renameFails || isset($this->files[$b])) return false; $this->files[$b]=$this->files[$a]; unset($this->files[$a]); return true; }
    function delete($p) { unset($this->files[$p]); return true; }
}
$stage=__DIR__.'/../../.tmp_ef_storage_tests'; if (!is_dir($stage)) mkdir($stage);
$source='/mnt/clientes/2026/QA/03.Models/01.QA_Fachada/Final/R00/scene.max';
$dest='/mnt/clientes/2026/QA/03.Models/01.QA_Fachada/Final/EF/01.QA-Fachada-MAX-ALT-EF.max';
$bytes='synthetic MAX bytes; never a real scene'; $fp=['size'=>strlen($bytes),'sha256'=>hash('sha256',$bytes)];
$cfg=['host'=>'fixture.invalid','port'=>2222,'user'=>'test','pass'=>'test'];
$local=$stage.'/ef-1.max'; file_put_contents($local,$bytes);
$nas=new MemoryNAS(); $nas->files[$source]=$bytes;
$transfer=function($host,$user,$pass,$local,$remote,$port) use ($nas) { $nas->files[$remote]=file_get_contents($local); return [true,'']; };
$run=fn()=>flow_ef_store_staged($nas,$cfg,$local,$dest,$fp,1,$transfer);
verify($run()==='UPLOAD_VPS','copy uses existing VPS transfer');
verify($nas->files[$source]===$bytes && $nas->files[$dest]===$bytes,'original preserved and destination identical');
verify($run()==='REUTILIZADO','identical destination reused after restart');
$nas->files[$dest]='different'; blocked($run,'different destination preserved'); verify($nas->files[$dest]==='different','no overwrite');
unset($nas->files[$dest]);file_put_contents($local,'changed');blocked($run,'changed staged bytes rejected');file_put_contents($local,$bytes);
$nas->renameFails=true; blocked($run,'interrupted publication remains retryable'); $nas->renameFails=false;
verify($run()==='UPLOAD_VPS','retry publishes without another render submission');
unset($nas->files[$dest]); $nas->redirect=true; blocked($run,'symlink or redirected root rejected'); $nas->redirect=false;
$badTransfer=fn()=>[false,'VPS/NAS communication failed'];
blocked(fn()=>flow_ef_store_staged($nas,$cfg,$local,$dest,$fp,1,$badTransfer),'communication failure keeps destination absent');
verify(!isset($nas->files[$dest]),'failed transfer never publishes final path');
$payload=['source'=>'\\\\192.168.0.250\\clientes\\2026\\QA\\03.Models\\01.QA_Fachada\\Final\\R00\\scene.max','fingerprint'=>$fp];
verify(flow_ef_paths($payload,'01.QA Fachada','QA')===[$source,$dest],'R00 maps to official EF filename and folder');
$payload['source']=str_replace('R00','R03',$payload['source']); verify(str_contains(flow_ef_paths($payload,'01.QA Fachada','QA')[0],'/R03/'),'later revisions supported');
$initial=$payload; $initial['source']=str_replace('R03\\','',$initial['source']); verify(str_contains(flow_ef_paths($initial,'01.QA Fachada','QA')[0],'/Final/scene.max'),'initial Finalização MAX without revision folder supported');
verify(str_contains(flow_ef_paths($initial,'01.QA Fachada','QA','Planta Humanizada')[1],'/Final/01.QA-Fachada-MAX-ALT-EF.max'),'plant destination preserves conventional upload mapping');
$payload['source']=str_replace('R03','..',$payload['source']); blocked(fn()=>flow_ef_paths($payload,'01.QA Fachada','QA'),'path traversal rejected');
$payload['source']='\\\\192.168.0.250\\clientes\\2026\\OTHER\\03.Models\\01.QA_Fachada\\Final\\R00\\scene.max'; blocked(fn()=>flow_ef_paths($payload,'01.QA Fachada','QA'),'cross-work source rejected');
verify(flow_upload_image_filename('01','QA','Fachada','MAX','ALT','R02','max')==='01.QA-Fachada-MAX-ALT-R02.max','conventional filename unchanged');
unlink($local);
echo "Storage fixtures complete\n";
