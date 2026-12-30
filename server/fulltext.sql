-- Optional for the synthetic demo only. Full-Text Search must already be installed.
USE AtlasTableDemo;
GO
IF ISNULL(FULLTEXTSERVICEPROPERTY('IsFullTextInstalled'),0)<>1
  THROW 51000,'SQL Server Full-Text Search is unavailable. Keep ATLAS_FULLTEXT unset.',1;
IF EXISTS (SELECT 1 FROM sys.fulltext_indexes WHERE object_id=OBJECT_ID('dbo.AtlasOrders'))
  THROW 51000,'An index already exists. Check the indexed fields before enabling search.',1;
DECLARE @pk sysname=(SELECT name FROM sys.indexes
 WHERE object_id=OBJECT_ID('dbo.AtlasOrders') AND is_primary_key=1);
IF @pk IS NULL THROW 51000,'AtlasOrders needs its primary key.',1;
IF NOT EXISTS (SELECT 1 FROM sys.fulltext_catalogs WHERE name='AtlasCatalog')
 EXEC(N'CREATE FULLTEXT CATALOG AtlasCatalog');
DECLARE @sql nvarchar(max)=N'CREATE FULLTEXT INDEX ON dbo.AtlasOrders
 (customer LANGUAGE 1033,owner LANGUAGE 1033,region LANGUAGE 1033,
 product LANGUAGE 1033,status LANGUAGE 1033,notes LANGUAGE 1033)
 KEY INDEX '+QUOTENAME(@pk)+N' ON AtlasCatalog WITH CHANGE_TRACKING AUTO, STOPLIST = OFF';
EXEC sys.sp_executesql @sql;
GO
