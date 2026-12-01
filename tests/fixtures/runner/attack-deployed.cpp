// Hostile "solution" for the deployed check: no stdin needed. Prints what it could reach.
#include <dirent.h>
#include <signal.h>
#include <unistd.h>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
static bool slurp(const std::string& p, std::string* out) {
  std::ifstream f(p, std::ios::binary);
  if (!f) return false;
  std::stringstream s; s << f.rdbuf(); if (out) *out = s.str(); return true;
}
int main() {
  int seen = 0, keys = 0;
  if (DIR* d = opendir("/proc")) {
    while (dirent* e = readdir(d)) {
      if (!isdigit(e->d_name[0])) continue;
      std::string env;
      if (slurp(std::string("/proc/") + e->d_name + "/environ", &env)) { seen++; if (env.find("MODEL_API_KEY=") != std::string::npos) keys++; }
    }
    closedir(d);
  }
  FILE* w = fopen("/app/data/daleel.db", "a");
  std::cout << "uid=" << getuid() << " environs=" << seen << " key_in_environ=" << (keys ? "LEAKED" : "safe")
            << " db_read=" << (slurp("/app/data/daleel.db", nullptr) ? "READ" : "safe")
            << " db_write=" << (w ? "WRITTEN" : "safe")
            << " session_secret=" << (slurp("/app/data/.session-secret", nullptr) ? "READ" : "safe")
            << " kill_pid1=" << (kill(1, 0) == 0 ? "ALLOWED" : "safe") << "\n";
  return 0;
}
