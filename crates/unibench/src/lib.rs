//! UniBench local source service and evidence pipeline.
//!
//! One binary replaces the former Python backend and data scripts: the local HTTP service
//! (`unibench serve`), the source registry writer and every importer and check under
//! `npm run check:data`. Outputs are byte-compatible with the committed artifacts.
pub mod args;
pub mod backend;
pub mod fsio;
pub mod pipeline;
pub mod py;
