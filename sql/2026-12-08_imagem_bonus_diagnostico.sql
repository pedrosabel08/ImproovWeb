-- Diagnóstico somente leitura, antes de qualquer classificação.
-- Confira os 46 registros e compare nomes e descrições com o escopo atualizado.
SELECT
    idimagens_cliente_obra,
    imagem_nome,
    tipo_imagem
FROM imagens_cliente_obra
WHERE
    obra_id = 119
ORDER BY
    imagem_nome,
    idimagens_cliente_obra;

SELECT COUNT(*) AS total
FROM imagens_cliente_obra
WHERE
    obra_id = 119;

SELECT
    idimagens_cliente_obra,
    obra_id,
    imagem_nome
FROM imagens_cliente_obra
WHERE
    UPPER(imagem_nome) LIKE '%(BONUS)%'
    OR UPPER(imagem_nome) LIKE '%(BÔNUS)%';

-- Após aplicar a migration, inspecione a classificação e os prefixos:
SELECT
    idimagens_cliente_obra,
    imagem_nome,
    is_bonus
FROM imagens_cliente_obra
WHERE
    obra_id = 119
ORDER BY
    imagem_nome,
    idimagens_cliente_obra;

SELECT COUNT(*) AS total, SUM(is_bonus = 0) AS regulares, SUM(is_bonus = 1) AS bonus
FROM imagens_cliente_obra
WHERE
    obra_id = 119;

-- CLASSIFICAÇÃO MANUAL: somente depois de confirmar 46 imagens, as três inclusões,
-- a renumeração e a correspondência nominal de cada um dos nove IDs abaixo.
-- Substitua os exemplos pelos IDs reais conferidos; não execute com a lista vazia.
-- 8 Hall de entrada - Angulo 2 - vista externa
-- 10 Piscina Externa - Angulo 2
-- 12 Sacada do Salao de festas
-- 20 Academia - Angulo 2
-- 22 Spa - Angulo 2
-- 23 Spa - Foco na banheira de gelo
-- 28 Living do apartamento tipo 1 com vista real fotografica - Angulo 2
-- 37 Living do apartamento Duplex com vista real fotografica - Angulo 2
-- 39 Terraco com piscina do apartamento Duplex com vista real fotografica - Angulo 2
-- START TRANSACTION;
-- UPDATE imagens_cliente_obra SET is_bonus = 1
-- WHERE obra_id = 119 AND idimagens_cliente_obra IN (ID_1, ID_2, ID_3, ID_4, ID_5, ID_6, ID_7, ID_8, ID_9);
-- SELECT idimagens_cliente_obra, imagem_nome, is_bonus FROM imagens_cliente_obra WHERE obra_id = 119 ORDER BY imagem_nome;
-- SELECT COUNT(*) AS total, SUM(is_bonus = 0) AS regulares, SUM(is_bonus = 1) AS bonus FROM imagens_cliente_obra WHERE obra_id = 119;
-- Confirme os nove registros e 46/37/9 antes de COMMIT; caso contrário, ROLLBACK.
-- COMMIT;

-- Prefixos: revise individualmente os IDs e dependências de NAS, renders e uploads.
-- Após essa revisão, a transferência para a flag pode usar o mesmo UPDATE por IDs
-- explicitamente aprovados. Não remover ou alterar imagem_nome neste procedimento.

SELECT
    idimagens_cliente_obra,
    imagem_nome,
    tipo_imagem,
    is_bonus
FROM imagens_cliente_obra
WHERE
    obra_id = 119
ORDER BY CAST(
        SUBSTRING_INDEX(imagem_nome, '.', 1) AS UNSIGNED
    );

START TRANSACTION;

UPDATE imagens_cliente_obra
SET
    imagem_nome = CONCAT(
        CASE idimagens_cliente_obra
            WHEN 3210 THEN 21
            WHEN 3388 THEN 22
            WHEN 3389 THEN 24
            WHEN 3390 THEN 25
            WHEN 3396 THEN 26
            WHEN 3211 THEN 27
            WHEN 3212 THEN 28
            WHEN 3213 THEN 29
            WHEN 3391 THEN 30
            WHEN 3392 THEN 31
            WHEN 3393 THEN 32
            WHEN 3394 THEN 34
            WHEN 3395 THEN 35
            WHEN 3217 THEN 36
            WHEN 3397 THEN 37
            WHEN 3218 THEN 38
            WHEN 3219 THEN 39
            WHEN 3220 THEN 40
            WHEN 3221 THEN 41
            WHEN 3398 THEN 42
            WHEN 3399 THEN 43
            WHEN 3222 THEN 44
            WHEN 3400 THEN 45
            WHEN 3231 THEN 46
        END,
        SUBSTRING(
            imagem_nome,
            LOCATE('.', imagem_nome)
        )
    )
WHERE
    obra_id = 119
    AND idimagens_cliente_obra IN (
        3210,
        3388,
        3389,
        3390,
        3396,
        3211,
        3212,
        3213,
        3391,
        3392,
        3393,
        3394,
        3395,
        3217,
        3397,
        3218,
        3219,
        3220,
        3221,
        3398,
        3399,
        3222,
        3400,
        3231
    )
ORDER BY CAST(
        SUBSTRING_INDEX(imagem_nome, '.', 1) AS UNSIGNED
    ) DESC;

UPDATE imagens_cliente_obra
SET
    imagem_nome = '19.NOW_BIO Academia - Angulo 1'
WHERE
    obra_id = 119
    AND idimagens_cliente_obra = 3209;

UPDATE imagens_cliente_obra
SET
    is_bonus = 1
WHERE
    obra_id = 119
    AND idimagens_cliente_obra IN (
        3384,
        3208,
        3385,
        3388,
        3212,
        3397,
        3219
    );

INSERT INTO
    imagens_cliente_obra (
        obra_id,
        cliente_id,
        imagem_nome,
        tipo_imagem,
        is_bonus,
        antecipada,
        dias_trabalhados,
        clima
    )
VALUES (
        119,
        55,
        '20.NOW_BIO Academia - Angulo 2',
        'Imagem Interna',
        1,
        0,
        0,
        ''
    ),
    (
        119,
        55,
        '23.NOW_BIO Spa - Foco na banheira de gelo',
        'Imagem Interna',
        1,
        0,
        0,
        ''
    ),
    (
        119,
        55,
        '33.NOW_BIO Living da suite Super master',
        'Unidade',
        0,
        1,
        0,
        ''
    );

SELECT
    idimagens_cliente_obra,
    imagem_nome,
    tipo_imagem,
    is_bonus
FROM imagens_cliente_obra
WHERE
    obra_id = 119
ORDER BY CAST(
        SUBSTRING_INDEX(imagem_nome, '.', 1) AS UNSIGNED
    );

SELECT
    COUNT(*) AS total,
    SUM(is_bonus = 0) AS regulares,
    SUM(is_bonus = 1) AS bonus,
    COUNT(
        DISTINCT CAST(
            SUBSTRING_INDEX(imagem_nome, '.', 1) AS UNSIGNED
        )
    ) AS numeros_distintos
FROM imagens_cliente_obra
WHERE
    obra_id = 119;

COMMIT;