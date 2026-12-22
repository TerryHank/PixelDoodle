CREATE TABLE IF NOT EXISTS pd_store (
 id varchar(40) primary key, name varchar(150) not null, login varchar(100) unique not null,
 pwd varchar(100) not null, state varchar(24) not null, price int not null,
 opened bigint not null, minutes_day int not null, metric varchar(16) not null,
 threshold_bp int, period_days int, periods int, assess_from bigint not null,
 wx varchar(128), ali varchar(128), policy_version int default 0 not null
);
CREATE TABLE IF NOT EXISTS pd_session (
 token varchar(64) primary key, store_id varchar(40) not null, expires bigint not null
);
CREATE TABLE IF NOT EXISTS pd_agent (
 id varchar(40) primary key, name varchar(150) not null, wx varchar(128), ali varchar(128)
);
CREATE TABLE IF NOT EXISTS pd_rule (
 id varchar(40) primary key, store_id varchar(40) not null, effective bigint not null,
 hq_bp int not null, shop_bp int not null, agent_bp int not null, agent_id varchar(40),
 collector varchar(12) not null, created bigint not null, unique(store_id,effective)
);
CREATE TABLE IF NOT EXISTS pd_device (
 id varchar(64) primary key, store_id varchar(40) not null, label varchar(120) not null,
 code varchar(64) unique not null, secret_hash varchar(64) not null, bound_at bigint not null,
 authority varchar(20) not null, active_order varchar(40), last_seen bigint, fault varchar(255),
 deposit bigint not null, deposit_state varchar(20) not null, revoked_at bigint, reported varchar(24),
 revision bigint default 0 not null
);
CREATE TABLE IF NOT EXISTS pd_order (
 id varchar(40) primary key, store_id varchar(40) not null, device_id varchar(64) not null,
 request_key varchar(100) not null, access_hash varchar(64) not null,
 channel varchar(16) not null, scene varchar(16) not null, amount int not null, fee int,
 rule_id varchar(40) not null, collector varchar(12) not null, merchant varchar(128) not null,
 hq_bp int not null, shop_bp int not null, agent_bp int not null, agent_id varchar(40),
 hq_acc varchar(128), shop_acc varchar(128), agent_acc varchar(128),
 hq_amt int not null, shop_amt int not null, agent_amt int not null,
 stage varchar(24) not null, settlement varchar(24) not null,
 trade_no varchar(128), created bigint not null, paid_at bigint, deadline bigint, started bigint, ended bigint,
 refunded bigint, pay_data text, reason varchar(300), settle_ref varchar(128),
 unique(device_id,request_key), unique(channel,trade_no)
);
CREATE TABLE IF NOT EXISTS pd_event (
 id bigint auto_increment primary key, store_id varchar(40) not null, object_id varchar(100) not null,
 kind varchar(50) not null, info text, actor varchar(120) not null, at_ms bigint not null
);
CREATE TABLE IF NOT EXISTS pd_ledger (
 id bigint auto_increment primary key, store_id varchar(40) not null, order_id varchar(40) not null,
 kind varchar(24) not null, total bigint not null, hq bigint not null, shop bigint not null,
 agent bigint not null, fee bigint not null, at_ms bigint not null, unique(order_id,kind)
);
CREATE TABLE IF NOT EXISTS pd_command (
 id varchar(40) primary key, store_id varchar(40) not null, device_id varchar(64) not null,
 order_id varchar(40), action_name varchar(20) not null, expires bigint, revision bigint not null,
 created bigint not null, ack_at bigint, sent_at bigint, attempts int default 0 not null
);
CREATE TABLE IF NOT EXISTS pd_alert (
 id varchar(40) primary key, store_id varchar(40) not null, object_id varchar(100) not null,
 kind varchar(40) not null, note varchar(300) not null, created bigint not null, resolved bigint, resolution varchar(255),
 dedup varchar(160) unique
);
CREATE TABLE IF NOT EXISTS pd_job (
 id varchar(100) primary key, order_id varchar(40) not null, kind varchar(30) not null,
 due bigint not null, attempts int not null, last_error varchar(300), done bigint
);
CREATE TABLE IF NOT EXISTS pd_reclaim (
 id varchar(40) primary key, store_id varchar(40) not null, assessment varchar(100) not null,
 devices text not null, total bigint not null, at_ms bigint not null, unique(store_id,assessment)
);
CREATE TABLE IF NOT EXISTS pd_art_workspace (
 id varchar(40) primary key, access_hash varchar(64) not null, created bigint not null
);
CREATE TABLE IF NOT EXISTS pd_art (
 id varchar(40) primary key, store_id varchar(40) not null, owner_hash varchar(64) not null, work_id varchar(64) not null,
 version_no int not null, checksum varchar(64) not null, progress int not null, title varchar(160) not null,
 created bigint not null, synced bigint, unique(owner_hash,work_id,version_no)
);
CREATE TABLE IF NOT EXISTS pd_telemetry (
 id bigint auto_increment primary key, device_id varchar(64) not null, store_id varchar(40) not null, at_ms bigint not null, payload text not null, archived bigint
);
