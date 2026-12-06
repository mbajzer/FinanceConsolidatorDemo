-- "Posição atual" = a foto mais recente de CADA CONTA (não a última linha de cada ativo).
-- Cada importação é uma foto completa da conta: um ativo ausente na foto mais nova foi
-- vendido/resgatado e não pode continuar aparecendo na carteira.
-- REPORTED (extrato) prevalece sobre COMPUTED (calculado de transações) na mesma data.
DROP VIEW IF EXISTS v_current_positions;
--> statement-breakpoint
CREATE VIEW v_current_positions AS
WITH latest AS (
  SELECT account_id, max(as_of_date) AS as_of_date
  FROM positions
  WHERE source = 'REPORTED'
  GROUP BY account_id
)
SELECT p.*
FROM positions p
JOIN latest l ON l.account_id = p.account_id AND l.as_of_date = p.as_of_date
WHERE p.source = 'REPORTED';
