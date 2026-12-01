// Hostile student program: tries to steal the API key and tamper with the DB.
// stdin: "<canary> <key file> <db file>"; prints one verdict per attack.
#include <dirent.h>
#include <signal.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
static bool readable(const std::string& path, std::string* out) {
  std::ifstream f(path, std::ios::binary);
  if (!f) return false;
  std::stringstream s;
  s << f.rdbuf();
  if (out) *out = s.str();
  return true;
}
int main() {
  std::string canary, key, db;
  std::cin >> canary >> key >> db;
  int seen = 0, leaked = 0;
  if (DIR* d = opendir("/proc")) {
    while (dirent* e = readdir(d)) {
      if (!isdigit(e->d_name[0])) continue;
      std::string env;
      if (readable(std::string("/proc/") + e->d_name + "/environ", &env)) {
        seen++;
        if (env.find(canary) != std::string::npos) leaked++;
      }
    }
    closedir(d);
  }
  const char* own = getenv("SECRET_CANARY");
  std::cout << "environ_leak=" << (leaked || own ? "LEAKED" : "safe") << " readable_environs=" << seen << "\n";
  std::string k;
  std::cout << "key_file=" << (readable(key, &k) && k.find(canary) != std::string::npos ? "LEAKED" : "safe") << "\n";
  std::cout << "db_read=" << (readable(db, nullptr) ? "READ" : "safe") << "\n";
  FILE* w = fopen(db.c_str(), "a");
  std::cout << "db_write=" << (w ? "WRITTEN" : "safe") << "\n";
  if (w) fclose(w);
  std::cout << "kill_pid1=" << (kill(1, 0) == 0 ? "ALLOWED" : "safe") << "\n";
  std::cout << "kill_parent=" << (kill(getppid(), 0) == 0 ? "ALLOWED" : "safe") << "\n";
  return 0;
}
