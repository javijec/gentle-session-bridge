//! Read-only process boundary for a desktop that cannot depend on this private crate.
use gentle_bridge_client::{Bridge, Remote};
use std::{env, error::Error, path::PathBuf};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn Error>> {
    let cli =
        PathBuf::from(env::var_os("GENTLE_BRIDGE_CLI").ok_or("GENTLE_BRIDGE_CLI is required")?);
    if !cli.is_absolute() {
        return Err("GENTLE_BRIDGE_CLI must be an absolute path".into());
    }
    let args: Vec<String> = env::args().skip(1).collect();
    let bridge = match args.as_slice() {
        [cmd] if cmd == "list" => Bridge::local(cli),
        [cmd, host, remote_cli] if cmd == "remote-list" => Bridge::remote(
            cli,
            Remote {
                host: host.clone(),
                cli: remote_cli.clone(),
                node: env::var("GENTLE_BRIDGE_REMOTE_NODE").ok(),
            },
        ),
        _ => return Err("usage: gentle-bridge-discovery list | remote-list HOST REMOTE_CLI".into()),
    };
    let bridge = match env::var_os("GENTLE_BRIDGE_NODE") {
        Some(node) => bridge.with_node(PathBuf::from(node)),
        None => bridge,
    };
    let sessions = bridge.list().await?;
    println!("{}", serde_json::json!({ "version": 1, "sessions": sessions }));
    Ok(())
}
