# The one owner of what the shell scripts tell their user; source it.
# Results go to standard output, the final error of a script to standard error.
result() {
  printf '%s\n' "$1"
}
fail() {
  printf '%s\n' "$1" >&2
  exit "${2:-1}"
}
