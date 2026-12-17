#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  int fd = open(argv[1], O_RDWR | O_NONBLOCK);
  if (fd < 0) { perror("Cannot open source for exclusive snapshot"); return 2; }
  /* SQLite's rollback-journal RESERVED byte excludes writers while readers may snapshot. */
  struct flock lock = { .l_type = F_WRLCK, .l_whence = SEEK_SET, .l_start = 0x40000001, .l_len = 1 };
  if (fcntl(fd, F_SETLK, &lock) < 0) {
    if (errno == EACCES || errno == EAGAIN) fprintf(stderr, "The source workspace is busy. Close the other writer and retry.\n");
    else perror("Cannot reserve source workspace");
    close(fd);
    return 2;
  }
  pid_t child = fork();
  if (child < 0) { perror("Cannot start snapshot worker"); close(fd); return 2; }
  if (child == 0) { close(fd); execv(argv[2], &argv[2]); perror("Cannot start snapshot worker"); _exit(2); }
  int status;
  while (waitpid(child, &status, 0) < 0) {
    if (errno != EINTR) { perror("Cannot wait for snapshot worker"); close(fd); return 2; }
  }
  close(fd);
  return WIFEXITED(status) ? WEXITSTATUS(status) : 2;
}
