#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <unistd.h>

static volatile sig_atomic_t stop_requested;
static volatile sig_atomic_t child_group;

static void request_stop(int signal_number) {
    (void)signal_number;
    stop_requested = 1;
    if (child_group > 0 && kill(-child_group, SIGKILL) != 0) kill(child_group, SIGKILL);
}

static int stop_supervisor(const char *marker) {
    FILE *file = fopen(marker, "r");
    if (!file) return 1;
    int pid = 0;
    int fields = fscanf(file, "%d", &pid);
    fclose(file);
    if (fields != 1 || pid <= 1) return 1;

    char proc_path[64];
    snprintf(proc_path, sizeof(proc_path), "/proc/%d/cmdline", pid);
    int fd = open(proc_path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 1;
    char args[8192];
    ssize_t bytes = read(fd, args, sizeof(args));
    close(fd);
    if (bytes <= 0) return 1;
    const char *end = args + bytes;
    const char *exe_end = memchr(args, 0, bytes);
    if (!exe_end || exe_end + 1 >= end) return 1;
    const char *path_end = memchr(exe_end + 1, 0, end - (exe_end + 1));
    if (!path_end || strcmp(exe_end + 1, marker) != 0) return 1;
    return kill(pid, SIGTERM) == 0 ? 0 : 1;
}

int main(int argc, char **argv) {
    if (argc == 3 && strcmp(argv[1], "--stop") == 0) return stop_supervisor(argv[2]);
    if (argc < 3) return 125;

    struct sigaction action = { .sa_handler = request_stop };
    sigemptyset(&action.sa_mask);
    if (sigaction(SIGTERM, &action, NULL) != 0) return 125;
    pid_t owner = getppid();
    if (prctl(PR_SET_PDEATHSIG, SIGTERM) != 0 || owner == 1 || getppid() != owner) return 125;

    FILE *file = fopen(argv[1], "w");
    if (!file) return 125;
    int written = fprintf(file, "%d\n", getpid());
    if (fclose(file) != 0 || written < 0 || stop_requested) return 125;

    pid_t child = fork();
    if (child < 0) return 125;
    if (child == 0) {
        if (setpgid(0, 0) != 0) _exit(125);
        execv(argv[2], argv + 2);
        perror("execv");
        _exit(126);
    }
    // Either side may run first. EACCES here means the child already executed.
    setpgid(child, child);
    child_group = child;
    int status;
    for (;;) {
        if (stop_requested) {
            if (kill(-child, SIGKILL) != 0) kill(child, SIGKILL);
            while (waitpid(child, &status, 0) < 0 && errno == EINTR) {}
            return 130;
        }
        pid_t result = waitpid(child, &status, 0);
        if (result == child) break;
        if (errno != EINTR) return 125;
    }
    child_group = 0;
    return stop_requested ? 130 : WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}
