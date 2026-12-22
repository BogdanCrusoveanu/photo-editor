fn main() {
    // `sqlx::migrate!` embeds the migrations, and Cargo does not notice a new file by itself.
    println!("cargo::rerun-if-changed=migrations");
}
