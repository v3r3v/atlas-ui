-- Run once, only on the Atlas demo. Use sparse ranks to avoid renumbering other rows.
USE AtlasTableDemo;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE dbo.AtlasOrders ADD manualOrder bigint NULL;
EXEC(N'ALTER TABLE dbo.AtlasOrders ADD sortKey AS (ISNULL(manualOrder,CONVERT(bigint,id)*1000000000)) PERSISTED;');
EXEC(N'CREATE UNIQUE INDEX IX_AtlasOrders_rank ON dbo.AtlasOrders(sortKey);');
COMMIT;
GO
