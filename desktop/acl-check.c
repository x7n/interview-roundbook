#include <errno.h>
#include <stdio.h>
#include <sys/acl.h>

int main(int argc, char **argv) {
  if (argc != 2) return 2;
  errno = 0;
  acl_t acl = acl_get_file(argv[1], ACL_TYPE_EXTENDED);
  if (!acl) {
    if (errno == ENOENT) return 0;
    perror("Cannot inspect workspace ACL");
    return 2;
  }
  acl_free(acl);
  fprintf(stderr, "The personal workspace has an access control list.\n");
  return 2;
}
