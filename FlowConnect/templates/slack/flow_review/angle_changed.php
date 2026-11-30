<?php

return static fn (array $p): array => flow_connect_tpl_message(flow_connect_tpl_title_with_actor(
    ($p['decisao'] ?? '') === 'reabertura' ? 'Prédio 3D: P00 reaberto.' : 'Prédio 3D: ângulo trocado.',
    $p
), $p);
