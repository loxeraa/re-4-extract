import struct
import os
from math import ceil

from shared import CLI_COLOR, GCA_Check

class DAT:
    BIG_ENDIAN_ONE = 0x01000000
    ALLIGNMENT = 0x20
    MAXIMUM_FILE_COUNT = 0x2000   # Arbitrary; however, I doubt this limit will ever be reached. For error reduction

    HEADER_SIZE       = 0x10

    def __init__(self):
        self.FileCount = 0
        self.FileOffsets = []
        self.FileExtensions = []
        self.FileData = []
        self.FileSizes = []

        self._endianness = "little"

    def read(self, path: str):
        if not os.path.exists(path): return False
        if not os.path.isfile(path): return False
        print(f"Parsing File: \t\t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")

        filesize = os.path.getsize(path)
        print(f"Filesize: \t\t{CLI_COLOR.OKCYAN}{hex(filesize)}{CLI_COLOR.ENDC}")

        with open(path, "rb") as file:
            self.FileCount = int.from_bytes(file.read(4), "little", signed=False)

            if self.FileCount >= self.BIG_ENDIAN_ONE:
                print(f"{CLI_COLOR.WARNING}Big Endian detected, swapping endianness{CLI_COLOR.ENDC}")
                self._endianness = "big"
                file.seek(file.tell() - 4)
                self.FileCount = int.from_bytes(file.read(4), self._endianness)

            if GCA_Check(path) or self.FileCount > self.MAXIMUM_FILE_COUNT:
                print(f"{CLI_COLOR.FAIL}GCA File Detected. {CLI_COLOR.ENDC}")
                self.FileCount = 0
                return False

            file.seek(self.HEADER_SIZE)

            print(f"Loading {self.FileCount} Offsets:\t", end='')
            self.FileOffsets    = [ int.from_bytes(file.read(4), self._endianness) for x in range(self.FileCount) ]
            self.FileOffsets.append(filesize)
            print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}\nCalculating Chunk Sizes:", end='')

            self.FileSizes      = [ self.FileOffsets[x + 1] - self.FileOffsets[x] for x in range(self.FileCount) ]
            print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}\nReading File Extensions:", end='')

            self.FileExtensions = [ struct.unpack("3sx", file.read(4))[0].decode("ascii") for x in range(self.FileCount)]
            print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}\nReading File Data:\t", end='')
            
            self.FileData       = [ self._getData(file, self.FileOffsets[x], self.FileSizes[x]) for x in range(self.FileCount) ]
            print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}")
        return True

    def addDir(self, path: str):
        print(f"Parsing Directory: \t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        finalFiles = []
        for root, _, files in os.walk(path):
            for file in files:
                finalFiles.append(f"{root}/{file}")
        
        print(f"Sorting Files By Numeric Order: ", end='')
        orderedList = [x for x in range(len(files))]
        for file in finalFiles:
            name = os.path.basename(file.split('.')[0])
            try:
                orderedList[int(name)] = file
            except:
                print(f"{CLI_COLOR.FAIL}Fail: Non-Numeric Filename! Aborting{CLI_COLOR.ENDC}")
                return
        print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}")

        print(f"Adding Files To Archive: ")
        for file in orderedList:
            print(f"{CLI_COLOR.OKCYAN}\t{file}{CLI_COLOR.ENDC}")
            if not self.addFile(file):
                print(f"{CLI_COLOR.FAIL}Fail: Unable To Add File{CLI_COLOR.ENDC}")
                return
        print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}")

    def addFile(self, path: str):
        if not os.path.exists(path): return False
        if not os.path.isfile(path): return False

        self.FileCount += 1
        self.FileOffsets.append(0)
        self.FileExtensions.append( os.path.splitext(path)[1][1:].upper() )
        self.FileData.append(open(path, "rb").read())
        self.FileSizes.append(os.path.getsize(path))

        return True

    def save(self, path: str):
        print(f"Saving Archive To: \t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        if os.path.dirname(path) != "":
            if not os.path.exists(os.path.dirname(path)): 
                os.makedirs(os.path.dirname(path))

        print(f"Calculating Offsets: ", end="")
        self._calculateOffsets()
        endiannessFlag = "<" if self._endianness == "little" else ">"
        print(f"{CLI_COLOR.OKGREEN}\tSuccess!{CLI_COLOR.ENDC}")
        
        print(f"Writing Data To File:")
        with open(path, "wb") as stream:
            print(f"{CLI_COLOR.OKCYAN}\tWriting Header")
            stream.write(self.FileCount.to_bytes(4, self._endianness))
            stream.seek(self.HEADER_SIZE)
            print(f"\tWriting Offsets")
            stream.write(struct.pack(endiannessFlag + "I" * self.FileCount, *self.FileOffsets))
            print(f"\tWriting Extensions")
            stream.write(struct.pack("3sx" * self.FileCount, *[self.FileExtensions[x].encode("ascii") for x in range(self.FileCount)]))
            print(f"\tWriting Filedata {CLI_COLOR.ENDC}")
            for index, file in enumerate(self.FileData):
                stream.seek(self.FileOffsets[index])
                stream.write(file)
        print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}")

    def setEndianness(self, endianness: str):
        self._endianness = endianness

    def extractAll(self, path: str):
        print(f"Extracting Archive To: \t{CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        for i in range(self.FileCount):
            self.extract(i, path)

    def extract(self, index: int, path: str):
        print(f"{CLI_COLOR.OKCYAN}\t{path}\\{index}.{self.FileExtensions[index]}:\t", end="")
        if path not in ["", "."]:
            if not os.path.exists(path):
                os.makedirs(path)

        if self.FileExtensions[index] == "\x00\x00\x00": ext = "DMY"
        else:                                            ext = self.FileExtensions[index]

        if index < self.FileCount:
            with open(f"{path}\\{index}.{ext}", "wb") as file:
                file.write(self.FileData[index])
        print(f"{CLI_COLOR.OKGREEN}Success!{CLI_COLOR.ENDC}")

    def _calculateOffsets(self):
        position = self._getHeaderSize()
        for index, filesize in enumerate(self.FileSizes):
            self.FileOffsets[index] = position
            position = ceil( (position + filesize) / self.ALLIGNMENT) * self.ALLIGNMENT

    def _getHeaderSize(self):
        return ceil( ( (self.HEADER_SIZE + (len(self.FileOffsets) * 4) + (len(self.FileExtensions) * 4) ) / self.ALLIGNMENT) ) * self.ALLIGNMENT

    def _getData(self, stream, offset, size):
        stream.seek(offset)
        return stream.read(size)