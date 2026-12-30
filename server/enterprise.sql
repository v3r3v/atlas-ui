-- Idempotent upgrade for the existing synthetic database.
USE AtlasTableDemo;
GO
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.AtlasOrders','U') IS NULL OR COL_LENGTH('dbo.AtlasOrders','manualOrder') IS NULL
  THROW 51000, 'Run the base demo setup first', 1;
IF OBJECT_ID('dbo.AtlasAudit','U') IS NULL
BEGIN
  CREATE TABLE dbo.AtlasAudit(
    eventId bigint IDENTITY PRIMARY KEY, atUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    actor nvarchar(120) NOT NULL, action nvarchar(32) NOT NULL, orderId int NULL,
    detail nvarchar(max) NOT NULL CHECK(ISJSON(detail)=1)
  );
  CREATE INDEX IX_AtlasAudit_order ON dbo.AtlasAudit(orderId,eventId DESC);
END;
IF OBJECT_ID('dbo.AtlasViews','U') IS NULL
  CREATE TABLE dbo.AtlasViews(
    viewId int IDENTITY PRIMARY KEY, owner nvarchar(120) NOT NULL, team nvarchar(80) NOT NULL,
    name nvarchar(40) NOT NULL, shared bit NOT NULL,
    config nvarchar(max) NOT NULL CHECK(ISJSON(config)=1),
    CONSTRAINT UQ_AtlasView UNIQUE(owner,team,name)
  );
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_product')
 CREATE INDEX IX_AtlasOrders_product ON dbo.AtlasOrders(product,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_product_desc')
 CREATE INDEX IX_AtlasOrders_product_desc ON dbo.AtlasOrders(product DESC,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_owner')
 CREATE INDEX IX_AtlasOrders_owner ON dbo.AtlasOrders(owner,id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND name='IX_AtlasOrders_quantity')
 CREATE INDEX IX_AtlasOrders_quantity ON dbo.AtlasOrders(quantity DESC,id);
COMMIT;
GO
