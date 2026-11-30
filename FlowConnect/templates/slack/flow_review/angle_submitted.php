<?php

return static fn (array $p): array => flow_connect_tpl_message(
    flow_connect_tpl_title_with_actor('Ângulos enviados para aprovação interna.', $p), $p
);
