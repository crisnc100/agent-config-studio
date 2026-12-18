# Build log fields

- Each copied launch block constructs its own optional arguments. Missing labels leave the original arguments intact, even under strict Bash and Zsh.
- The Claude CLI block uses the system Perl monotonic clock around the guarded call. If either reading fails, the handler omits duration and still records the outcome. A delegate or native agent supplies its own reported duration when available.
- Wrapper launches keep their own timer and log entry. The new offline test checks the actual shell arguments and sends only record commands to the real writer with a temporary home.
