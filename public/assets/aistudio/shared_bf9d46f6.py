import os

from colorama import init
init()

class CLI_COLOR:
    OKCYAN = '\033[96m'
    OKGREEN = '\033[92m'
    WARNING = '\033[93m'
    FAIL = '\033[91m'
    ENDC = '\033[0m'
    ENDC = '\033[0m'
    ULN = '\033[4m'

def GCA_Check(path: str):
    if os.path.exists(path):
        if os.path.isfile(path):
            with open(path, "rb") as file:
                try:
                    return file.read(4).decode("ascii") == "GCAX"
                except: pass
    return False
