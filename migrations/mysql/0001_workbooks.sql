CREATE TABLE sheets_workbooks (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  title VARCHAR(160) NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  trashed INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  doc LONGTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
--> statement-breakpoint
CREATE INDEX sheets_workbooks_owner_idx ON sheets_workbooks (owner_id);
--> statement-breakpoint
CREATE TABLE sheets_blocks (
  workbook_id VARCHAR(64) NOT NULL,
  tab_id VARCHAR(64) NOT NULL,
  block_no INTEGER NOT NULL,
  cells LONGTEXT NOT NULL,
  PRIMARY KEY (workbook_id, tab_id, block_no)
);
--> statement-breakpoint
CREATE TABLE sheets_ops (
  workbook_id VARCHAR(64) NOT NULL,
  revision INTEGER NOT NULL,
  op_id VARCHAR(64) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  label VARCHAR(160) NOT NULL,
  structural INTEGER NOT NULL DEFAULT 0,
  version_name VARCHAR(160),
  ops LONGTEXT NOT NULL,
  inverse LONGTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (workbook_id, revision)
);
--> statement-breakpoint
CREATE UNIQUE INDEX sheets_ops_idempotent_idx ON sheets_ops (workbook_id, actor_id, op_id);
--> statement-breakpoint
CREATE TABLE sheets_access (
  workbook_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  email VARCHAR(254) NOT NULL,
  access_role VARCHAR(16) NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (workbook_id, user_id)
);
--> statement-breakpoint
CREATE INDEX sheets_access_user_idx ON sheets_access (user_id);
--> statement-breakpoint
CREATE TABLE sheets_comments (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  workbook_id VARCHAR(64) NOT NULL,
  tab_id VARCHAR(64) NOT NULL,
  row_no INTEGER NOT NULL,
  col_no INTEGER NOT NULL,
  parent_id VARCHAR(64),
  author_id VARCHAR(128) NOT NULL,
  author_name VARCHAR(160) NOT NULL,
  body VARCHAR(2000) NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
--> statement-breakpoint
CREATE INDEX sheets_comments_book_idx ON sheets_comments (workbook_id);
--> statement-breakpoint
CREATE TABLE sheets_proposals (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  workbook_id VARCHAR(64) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  base_revision INTEGER NOT NULL,
  status VARCHAR(16) NOT NULL,
  summary VARCHAR(2000) NOT NULL,
  payload LONGTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
--> statement-breakpoint
CREATE INDEX sheets_proposals_book_idx ON sheets_proposals (workbook_id);
--> statement-breakpoint
CREATE TABLE sheets_presence (
  workbook_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  user_name VARCHAR(160) NOT NULL,
  tab_id VARCHAR(64) NOT NULL,
  row_no INTEGER NOT NULL,
  col_no INTEGER NOT NULL,
  seen_at BIGINT NOT NULL,
  PRIMARY KEY (workbook_id, user_id)
);
