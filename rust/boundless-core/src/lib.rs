#![forbid(unsafe_code)]

//! Embeddable Rust + Axum core library for Boundless Notes.
//!
//! Can run either as a standalone CLI server (`boundless-core`) or be embedded
//! directly inside a future macOS / Windows desktop shell (e.g. Tauri 2.0) on a
//! loopback ephemeral port (`127.0.0.1:0`) without shipping Python or Node.

pub mod access;
pub mod ai_boundary;
pub mod server;
pub mod store;
pub mod tools;
