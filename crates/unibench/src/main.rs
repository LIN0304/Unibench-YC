//! `unibench`: the UniBench local service and evidence pipeline.

use std::process::ExitCode;
use unibench::pipeline;

const USAGE: &str = "usage: unibench <command> [options]

commands:
  recover-catalog   Validate and extract the original Frontier Benchmark Atlas data
  import-openai     Rebuild OpenAI comparison-table observations from preserved web text
  import-frontier   Rebuild source-attributed observations from retained official reports
  import-deepseek   Rebuild the DeepSeek V4.1 Flash release from its retained model card
  import-release    Build score datasets from the release specs in data/releases
  build-pulse       Rebuild the Pulse experience in public/continuum from reviewed evidence
  audit-freshness   Reproduce the retained source-freshness audit without networking
  package-taste     Package the verified local Taste build as a ZIP archive
  serve             Run the loopback HTTP service, fixed-source refresh jobs and monitoring
";

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let Some(command) = args.next() else {
        eprint!("{USAGE}");
        return ExitCode::from(2);
    };
    let rest: Vec<String> = args.collect();
    match command.as_str() {
        "recover-catalog" => pipeline::recover_catalog::main(&rest),
        "import-openai" => pipeline::import_openai::main(&rest),
        "import-frontier" => pipeline::import_frontier::main(&rest),
        "import-deepseek" => pipeline::import_deepseek::main(&rest),
        "import-release" => pipeline::import_release::main(&rest),
        "build-pulse" => pipeline::build_pulse::main(&rest),
        "audit-freshness" => pipeline::audit_freshness::main(&rest),
        "package-taste" => pipeline::package_taste::main(&rest),
        "serve" => unibench::backend::server::main(&rest),
        "-h" | "--help" | "help" => {
            print!("{USAGE}");
            ExitCode::SUCCESS
        }
        other => {
            eprintln!("{USAGE}unibench: error: unknown command '{other}'");
            ExitCode::from(2)
        }
    }
}
