<?php
declare(strict_types=1);

namespace FlowTimeline;

final class ReadDatabase
{
    private bool $active = false;
    private int $queryCount = 0;
    private float $queryMilliseconds = 0;

    public function __construct(private \mysqli $db) {}

    public static function connect(): self
    {
        \mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
        $values = [];
        foreach (['HOST', 'PORT', 'USERNAME', 'PASSWORD', 'DATABASE'] as $name) {
            $values[$name] = \improov_env('FLOW_TIMELINE_DB_' . $name, '');
        }
        $port = filter_var($values['PORT'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 65535]]);
        if (!$port || in_array('', $values, true)) throw new \RuntimeException('Conexão de leitura indisponível.');
        $db = new \mysqli($values['HOST'], $values['USERNAME'], $values['PASSWORD'], $values['DATABASE'], $port);
        $db->set_charset('utf8mb4');
        return new self($db);
    }

    public function connection(): \mysqli
    {
        if (!$this->active) throw new \LogicException('Consulta fora do snapshot.');
        return $this->db;
    }

    public function snapshot(callable $work): mixed
    {
        try {
            $this->db->query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            $this->db->begin_transaction(MYSQLI_TRANS_START_READ_ONLY | MYSQLI_TRANS_START_WITH_CONSISTENT_SNAPSHOT);
            $this->active = true;
            return $work();
        } finally {
            try {
                if ($this->active) $this->db->rollback();
            } finally {
                $this->active = false;
                $this->db->close();
            }
        }
    }

    public function rows(string $sql, array $values): array
    {
        if (!preg_match('/^SELECT\s/i', $sql)) throw new \LogicException('Consulta inválida.');
        $started = hrtime(true);
        $statement = $this->connection()->prepare($sql);
        $this->queryCount++;
        try {
            $statement->execute($values);
            return $statement->get_result()->fetch_all(MYSQLI_ASSOC);
        } finally {
            $statement->close();
            $this->queryMilliseconds += (hrtime(true) - $started) / 1e6;
        }
    }

    public function metrics(): array
    {
        return ['queries' => $this->queryCount, 'sql_ms' => round($this->queryMilliseconds, 2)];
    }
}
