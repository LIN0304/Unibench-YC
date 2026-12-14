//! The local source service that replaced `backend/` (Python): the fixed source registry,
//! the bounded public fetcher, the pricing adapters, the advisory contract and the
//! loopback HTTP server. Each module keeps the contracts, messages and data semantics of
//! the Python module it replaces.

pub mod advisory;
pub mod fetcher;
pub mod pricing;
pub mod server;
pub mod service;
pub mod sources;
