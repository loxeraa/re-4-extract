import JSZip from 'jszip';

const FIXED_DAT_PY = `import struct
import os
from math import ceil

from shared import CLI_COLOR, GCA_Check


class DAT:
    BIG_ENDIAN_ONE = 0x01000000
    ALLIGNMENT = 0x20
    MAXIMUM_FILE_COUNT = 0x2000
    HEADER_SIZE = 0x10

    def __init__(self):
        self.FileCount = 0
        self.FileOffsets = []
        self.FileExtensions = []
        self.FileData = []
        self.FileSizes = []
        self._endianness = "little"

    def read(self, path: str):
        if not os.path.exists(path) or not os.path.isfile(path):
            return False
        print(f"Parsing File: \\t\\t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        filesize = os.path.getsize(path)
        print(f"Filesize: \\t\\t{CLI_COLOR.OKCYAN}{hex(filesize)}{CLI_COLOR.ENDC}")

        with open(path, "rb") as file:
            self.FileCount = int.from_bytes(file.read(4), "little", signed=False)
            if self.FileCount >= self.BIG_ENDIAN_ONE:
                print(f"{CLI_COLOR.WARNING}Big Endian detected, swapping endianness{CLI_COLOR.ENDC}")
                self._endianness = "big"
                file.seek(0)
                self.FileCount = int.from_bytes(file.read(4), self._endianness)

            if GCA_Check(path) or self.FileCount > self.MAXIMUM_FILE_COUNT:
                print(f"{CLI_COLOR.FAIL}Not a valid RE4 DAT container.{CLI_COLOR.ENDC}")
                self.FileCount = 0
                return False

            file.seek(self.HEADER_SIZE)
            self.FileOffsets = [int.from_bytes(file.read(4), self._endianness) for _ in range(self.FileCount)]
            self.FileOffsets.append(filesize)
            self.FileSizes = [self.FileOffsets[x + 1] - self.FileOffsets[x] for x in range(self.FileCount)]
            self.FileExtensions = [struct.unpack("3sx", file.read(4))[0].decode("ascii", errors="replace") for _ in range(self.FileCount)]
            self.FileData = [self._getData(file, self.FileOffsets[x], self.FileSizes[x]) for x in range(self.FileCount)]
        return True

    def addDir(self, path: str):
        print(f"Parsing Directory: \\t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        finalFiles = []
        for root, _, files in os.walk(path):
            for file in files:
                finalFiles.append(os.path.join(root, file))

        orderedList = [None] * len(finalFiles)
        for file in finalFiles:
            name = os.path.splitext(os.path.basename(file))[0]
            try:
                idx = int(name)
                orderedList[idx] = file
            except Exception:
                print(f"{CLI_COLOR.FAIL}Fail: Non-Numeric Filename ({file})! Aborting{CLI_COLOR.ENDC}")
                return

        for file in orderedList:
            if file is None or not self.addFile(file):
                print(f"{CLI_COLOR.FAIL}Fail: Unable To Add File{CLI_COLOR.ENDC}")
                return

    def addFile(self, path: str):
        if not os.path.exists(path) or not os.path.isfile(path):
            return False
        self.FileCount += 1
        self.FileOffsets.append(0)
        self.FileExtensions.append(os.path.splitext(path)[1][1:].upper().ljust(3, "\\x00")[:3])
        with open(path, "rb") as f:
            self.FileData.append(f.read())
        self.FileSizes.append(os.path.getsize(path))
        return True

    def save(self, path: str):
        if os.path.dirname(path):
            os.makedirs(os.path.dirname(path), exist_ok=True)
        self._calculateOffsets()
        endiannessFlag = "<" if self._endianness == "little" else ">"
        with open(path, "wb") as stream:
            stream.write(self.FileCount.to_bytes(4, self._endianness))
            stream.seek(self.HEADER_SIZE)
            stream.write(struct.pack(endiannessFlag + "I" * self.FileCount, *self.FileOffsets))
            stream.write(struct.pack("3sx" * self.FileCount, *[self.FileExtensions[x].encode("ascii") for x in range(self.FileCount)]))
            for index, data in enumerate(self.FileData):
                stream.seek(self.FileOffsets[index])
                stream.write(data)

    def setEndianness(self, endianness: str):
        self._endianness = endianness

    def extractAll(self, path: str):
        for i in range(self.FileCount):
            self.extract(i, path)

    def extract(self, index: int, path: str):
        if path not in ["", "."]:
            os.makedirs(path, exist_ok=True)
        ext = "DMY" if self.FileExtensions[index] == "\\x00\\x00\\x00" else self.FileExtensions[index].strip("\\x00")
        if index < self.FileCount:
            with open(os.path.join(path, f"{index}.{ext}"), "wb") as file:
                file.write(self.FileData[index])

    def _calculateOffsets(self):
        position = self._getHeaderSize()
        for index, filesize in enumerate(self.FileSizes):
            self.FileOffsets[index] = position
            position = ceil((position + filesize) / self.ALLIGNMENT) * self.ALLIGNMENT

    def _getHeaderSize(self):
        return ceil(((self.HEADER_SIZE + (len(self.FileOffsets) * 4) + (len(self.FileExtensions) * 4)) / self.ALLIGNMENT)) * self.ALLIGNMENT

    def _getData(self, stream, offset, size):
        stream.seek(offset)
        return stream.read(size)
`;

const FIXED_INTERFACE_PY = `import sys
import argparse
from pathlib import Path
from shared import CLI_COLOR, GCA_Check
from GCA import GCA
from DAT import DAT

parser = argparse.ArgumentParser(description='Universal RE4 DAT Extractor.')
parser.add_argument('mode', type=str, help="Valid options [extract, e, pack, p]")
parser.add_argument('--format', '-f', type=str, help="Valid options [gca, dat] default: dat", default="dat")
parser.add_argument('--endianness', '-e', type=str, help='Valid options [little, big] default: little', default="little")
parser.add_argument('target', type=str, help='Path to target file/directory')
parser.add_argument('output', type=str, help='Path to destination file/directory')
args = parser.parse_args()

if args.mode.lower() not in ["extract", "e", "pack", "p"]:
    print(f"{CLI_COLOR.FAIL}Did Not Select Proper Pack/Extract Mode!{CLI_COLOR.ENDC}")
    sys.exit(1)

if args.mode.lower() in ["extract", "e"]:
    if GCA_Check(args.target):
        file = GCA()
        path = str(Path(args.output).parent.absolute())
    else:
        file = DAT()
        path = args.output
    if not file.read(args.target):
        print(f"{CLI_COLOR.FAIL}Unable to parse DAT file.{CLI_COLOR.ENDC}")
        sys.exit(1)
    file.extractAll(path)
elif args.mode.lower() in ["pack", "p"]:
    if args.format.lower() in ["gca", "g"]:
        file = GCA()
    else:
        file = DAT()
        file.setEndianness(args.endianness.lower())
    file.addDir(args.target)
    file.save(args.output)
`;

export async function downloadWindowsSendToBundle(): Promise<Blob> {
  const zip = new JSZip();
  const root = zip.folder('RE4-Universal-DAT-Packer')!;
  const py = root.folder('RE4-DAT')!;
  const bats = root.folder('bats')!;

  py.file('DAT.py', FIXED_DAT_PY);
  py.file('interface.py', FIXED_INTERFACE_PY);
  py.file(
    'shared.py',
    `import os
from colorama import init
init()

class CLI_COLOR:
    OKCYAN = '\\033[96m'
    OKGREEN = '\\033[92m'
    WARNING = '\\033[93m'
    FAIL = '\\033[91m'
    ENDC = '\\033[0m'

def GCA_Check(path: str):
    if os.path.exists(path) and os.path.isfile(path):
        with open(path, "rb") as file:
            try:
                return file.read(4).decode("ascii") == "GCAX"
            except Exception:
                pass
    return False
`
  );

  bats.file('DAT - extract.bat', '@echo off\npython "%appdata%\\RE4-DAT\\interface.py" extract %1 "%~dpn1"\n');
  bats.file('DAT - pack DAT (big).bat', '@echo off\npython "%appdata%\\RE4-DAT\\interface.py" pack -f dat -e big %1 "%~1.dat"\n');
  bats.file('DAT - pack DAT (little).bat', '@echo off\npython "%appdata%\\RE4-DAT\\interface.py" pack -f dat %1 "%~1.dat"\n');
  bats.file('DAT - pack GCA.bat', '@echo off\npython "%appdata%\\RE4-DAT\\interface.py" pack -f gca %1 "%~1.dat"\n');

  root.file(
    'setup.bat',
    '@echo off\npip install colorama pywin32\nxcopy /s "RE4-DAT" "%appdata%\\RE4-DAT" /I /Y\nxcopy /e /v "bats" "%appdata%\\Microsoft\\Windows\\SendTo\\" /Y\npause\n'
  );
  root.file(
    'uninstall.bat',
    '@echo off\ndel "%appdata%\\Microsoft\\Windows\\SendTo\\DAT - extract.bat"\ndel "%appdata%\\Microsoft\\Windows\\SendTo\\DAT - pack DAT (big).bat"\ndel "%appdata%\\Microsoft\\Windows\\SendTo\\DAT - pack DAT (little).bat"\ndel "%appdata%\\Microsoft\\Windows\\SendTo\\DAT - pack GCA.bat"\nrmdir /S /Q "%appdata%\\RE4-DAT"\npause\n'
  );

  return zip.generateAsync({ type: 'blob' });
}
