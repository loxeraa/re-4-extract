from datetime import datetime
from time import mktime
import struct
import os
from dataclasses import dataclass, astuple
from win32 import win32api
from binascii import crc32
import filetime

from shared import CLI_COLOR

class GCA:
    GCA_HEADER = "GCAX"
    GCA_FILETABLE_HEADER = "GCA3"

    HEADER_PACK_FMT = "<4s4xI4x"
    HEADER_SIZE       = 0x10
    @dataclass
    class _header:
        Signature: str = "GCAX"
        OffsetFiletable: int = 0

    FILETABLE_HEADER_PACK_FMT = "<4s4xI8x2I4x"
    FILETABLE_HEADER_SIZE       = 0x20
    @dataclass
    class _fileTableHeader:
        Signature:  str = "GCA3"
        Size:       int = 0
        Checksum:    int = -1
        Count:      int = 0

    FILEENTRY_PACK_FMT = "<2IQIII4x"
    FILEENTRY_SIZE       = 0x20
    @dataclass
    class _fileEntry:
        Checksum:       int = -1
        Attributes:     int = 20
        Filetime:       int = 0
        Datasize:       int = 0
        Compressed:     int = -1
        Filesize:       int = 0


    def __init__(self):
        self.Header             = self._header()
        self.Filesize           = 0
        self.FiletableHeader    = self._fileTableHeader()
        self.FiletableEntries   = []
        self.FileData           = []
        self.FileNames          = []

    def read(self, path: str) -> bool:
        # validate the path
        if not os.path.exists(path): return False
        if not os.path.isfile(path): return False

        # Get the file handle
        self.Filesize = os.path.getsize(path)
        try:    stream = open(path, "rb")
        except: return False

        if not self._getHeader(stream):             return False
        if not self._getFiletableHeader(stream):    return False
        if not self._getFiletableEntries(stream):   return False
        if not self._getFileNames(stream):          return False
        if not self._getFileData(stream):           return False

        return True

    def save(self, path: str) -> bool:
        print(f"Saving File To: {CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        if os.path.dirname(path) != "":
            if not os.path.exists(os.path.dirname(path)): 
                os.makedirs(os.path.dirname(path))

        # FILETABLE ENTRIES
        print(f"\tFormatting Filetable Entries{CLI_COLOR.ENDC}", end=': ')
        filetableEntries        = self._generateFiletableEntries()
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        # FILENAMES
        print(f"\tFormatting Filenames{CLI_COLOR.ENDC}",  end=': ')
        strings                 = self._generateStrings()
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        # FILETABLE HEADER
        print(f"\tFormatting Filetable Header{CLI_COLOR.ENDC}", end=': ')
        filetableHeaderData     = self._generateFiletableHeader(filetableEntries, strings)
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        # DATA
        print(f"\tFormatting Data{CLI_COLOR.ENDC}", end=': ')
        fileData                = self._generateData()
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        # HEADER
        print(f"\tFormatting Header{CLI_COLOR.ENDC}", end=': ')
        self.Header.OffsetFiletable = self.HEADER_SIZE + len(fileData)
        headerData              = self._generateHeader()
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        # SERIALIZATION
        print(f"\tWriting Data To File{CLI_COLOR.ENDC}", end=': ')
        with open(path, "wb") as stream:
            stream.write(headerData)
            stream.write(fileData)
            stream.write(filetableHeaderData)
            stream.write(filetableEntries)
            stream.write(strings)
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")

        return True

    def extract(self, path: str, item, stripAttrib: bool = True):
        if self.FiletableEntries[item].Attributes == 0x10: return True  # Ignore directories
        try:
            # If the requested item is a filename, convert it to index
            if isinstance(item, str):       
                item = self._getIndexFromBasename(item)

            # validate the bounds
            if item < 0:                            return self._failure()    # Bad index
            if len(self.FileNames) < item:          return self._failure()    # Exceeds bounds of array
            if len(self.FileData) < item:           return self._failure()    # Exceeds bounds of array
            if len(self.FiletableEntries) < item:   return self._failure()    # Exceeds bounds of array

            # Calculate final path, and create directory tree
            outpath = f"{path}\\{self.FileNames[item]}"
            if os.path.dirname(os.path.dirname(outpath)) != "":
                if not os.path.exists(os.path.dirname(outpath)):
                    os.makedirs(os.path.dirname(outpath))

            print(f"{CLI_COLOR.OKCYAN}\tExtracting {os.path.basename(self.FileNames[item])} to {outpath}{CLI_COLOR.ENDC}")

            # Write the data
            with open(outpath, "wb") as stream:
                stream.write(self.FileData[item])

            # convert the FILETIME to time, assign it to the file
            convertedDateTime = filetime.to_datetime(self.FiletableEntries[item].Filetime)
            convertedTime = mktime(convertedDateTime.timetuple())
            os.utime(outpath, (convertedTime, convertedTime))
            
            # If desired write the file attributes (Note this includes read only flags)
            if not stripAttrib:
                win32api.SetFileAttributes(outpath, self.FiletableEntries[item].Attributes)
            
            return True
        except:
            return self._failure()

    def extractAll(self, path: str):
        print(f"Extracting All Entries: ")
        # Extract each item in the file
        for i in range(self.FiletableHeader.Count):
            if not self.extract(path, i):
                return False

    def getFilenames(self):
        return self.FileNames

    def addDir(self, path: str):
        print(f"Adding Directory: {CLI_COLOR.OKCYAN}{path}{CLI_COLOR.ENDC}")
        # Validate
        if not os.path.exists(path): return False
        if not os.path.isdir(path): return False

        for root, _, files in os.walk(path):
            for file in files:
                self.addFile(os.path.relpath(f"{root}/{file}"))


    def addFile(self, path: str):
        # Validate
        if not os.path.exists(path): return False
        if not os.path.isfile(path): return False

        # Get the data
        data = open(path, "rb").read()

        # Get file entry info
        fileInfo = self._getFileInfo(path)
        fileInfo.Checksum = crc32(data)

        # Add the entry
        self.FileData.append(data)
        self.FiletableEntries.append( fileInfo )
        self.FileNames.append( os.path.relpath(path) )

        # Update the count
        self.FiletableHeader.Count += 1

        print(f"{CLI_COLOR.OKCYAN}\tAdded File: {path}{CLI_COLOR.ENDC}")

    def _generateFiletableEntries(self):
        data = b''
        for entry in self.FiletableEntries:
            data += struct.pack( self.FILEENTRY_PACK_FMT, *astuple(entry) )
        return data

    def _generateFiletableHeader(self, fileEntries, fileNames):
        # Checksum its self is ignored for the checksum calculation (cyclical hell)
        self.FiletableHeader.Checksum = 0
        self.FiletableHeader.Size = self.FILETABLE_HEADER_SIZE + len(fileEntries + fileNames)

        # Create the data structure, calculate the crc, update the crc field, and return
        fhTuple = astuple(self.FiletableHeader)
        data = struct.pack( self.FILETABLE_HEADER_PACK_FMT, self.FiletableHeader.Signature.encode("ascii"), *fhTuple[1:] )
        return data[0:0x14] + crc32(data + fileEntries + fileNames).to_bytes(4, "little") + data[0x18:]

    def _generateData(self):
        data = b''
        for datum in self.FileData:
            data += datum
        return data

    def _generateHeader(self):
        return struct.pack( self.HEADER_PACK_FMT, self.Header.Signature.encode("ascii"), *astuple(self.Header)[1:] )

    def _generateStrings(self):
        data = b''
        for name in self.FileNames:
            data += len(name).to_bytes(2, "little") + name.encode("ascii")
        return data


    def _getFileInfo(self, path):
        # Create the file info
        fileTime = filetime.from_datetime( datetime.fromtimestamp( os.path.getmtime(path) ) )
        attributes = win32api.GetFileAttributes( path )
        datasize = os.path.getsize(path)

        # Return everything, but checksum. That gets set in above scope
        return self._fileEntry(None, attributes, fileTime, datasize, 0, datasize)

    def _getIndexFromBasename(self, name) -> int:
        if not self.FileNames: return -1

        for index, filename in enumerate(self.FileNames):
            if os.path.basename(filename) == name: return index

        return -1

    def _failure(self):
        print(f"{CLI_COLOR.FAIL}Failure{CLI_COLOR.ENDC}")
        return False

    # Gets data from stream, and ensures the data is the right size
    def _getData(self, stream, size: int, offset: int = -1):
        # if an offset is set use it
        if offset > 0:
            stream.seek(offset)

        # Read the data, and make sure we got it all
        data = stream.read(size)
        if len(data) < size: return None
        
        return data

    def _getStructuredData(self, stream, size, structure, structure_fmt, offset: int = -1):
        if ( data := self._getData(stream, size, offset) ):
            return structure( *struct.unpack(structure_fmt, data) )

        # On failure
        return None

    def _getHeader(self, stream):
        print("Parsing Header:\t\t\t", end='')
        # Get the data
        self.Header = self._getStructuredData(stream, self.HEADER_SIZE, self._header, self.HEADER_PACK_FMT)
        
        # Validate
        if not self.Header:                                             return False    # Get Structured data failed
        if self.Header.Signature.decode("ascii") != self.GCA_HEADER:    return False    # Signature mismatch
        if self.Header.OffsetFiletable >= self.Filesize:                return False    # Offset exceeds bounds of file
        
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")
        return True

    def _getFiletableHeader(self, stream):
        print(f"Parsing File Table:\t\t", end='')
        # Ensure we have what we need to get the data
        if not self.Header: return False

        # Get the data
        self.FiletableHeader = self._getStructuredData(stream, self.FILETABLE_HEADER_SIZE, self._fileTableHeader, self.FILETABLE_HEADER_PACK_FMT, self.Header.OffsetFiletable)

        # Validate
        if not self.FiletableHeader:                                                                    return False    # Get structured data failed
        if self.FiletableHeader.Signature.decode("ascii") != self.GCA_FILETABLE_HEADER:                 return False    # Signature mismatch
        if self.Filesize != (stream.tell() - self.FILETABLE_HEADER_SIZE) + self.FiletableHeader.Size:   return False    # Filetable size doesn't match size of remaining data
        if self.FiletableHeader.Count * self.FILEENTRY_SIZE > self.FiletableHeader.Size:                return False    # Filetable size not big enough for file entry headers

        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")
        return True

    def _getFiletableEntries(self, stream):
        print(f"Parsing File Table Entries:\t", end='')
        # Ensure we have what we need to get the data
        if not self.FiletableHeader: return False
        
        # Get the data
        self.FiletableEntries = [ self._getStructuredData(stream, self.FILEENTRY_SIZE, self._fileEntry, self.FILEENTRY_PACK_FMT) for x in range(self.FiletableHeader.Count) ]

        # Validate
        if not self.FiletableEntries: return False                              # Not object

        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")
        return True

    def _getFileNames(self, stream):
        print(f"Parsing File Names:\t\t", end='')
        # Ensure we have what we need to get the data
        if not self.FiletableHeader: return False

        # Get the data
        try:
            self.FileNames = [ stream.read( int.from_bytes(stream.read(2), "little") ).decode("ascii") for x in range(self.FiletableHeader.Count)  ]
        except: return False

        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")
        return True

    def _getFileData(self, stream):
        print(f"Parsing File Data:\t\t", end='')
        # Data is sequential, so we start at the top and work our way down
        stream.seek(self.HEADER_SIZE)
        self.FileData = []

        for i in range(len(self.FiletableEntries)):
            data = stream.read( self.FiletableEntries[i].Datasize )
            if crc32(data) != self.FiletableEntries[i].Checksum:
                print(f"{CLI_COLOR.WARNING}Warning Checksums Don't Match: {self.FileNames[i]}{CLI_COLOR.ENDC}")
            self.FileData.append( data )
        print(f"{CLI_COLOR.OKGREEN}Success{CLI_COLOR.ENDC}")
        return True