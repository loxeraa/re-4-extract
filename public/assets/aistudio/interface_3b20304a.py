import sys
import os
import argparse
from pathlib import Path
from shared import CLI_COLOR, GCA_Check
from GCA import GCA
from DAT import DAT

parser = argparse.ArgumentParser(description='Universal RE4 DAT Extractor.')
parser.add_argument( 'mode', type=str, help="Determines if we're extracting or packing a DAT. Valid options [extract, e, pack, p]")
parser.add_argument('--format', '-f', type=str, help=f"Type of DAT to be generated. Valid options [gca, dat] default: dat", default="dat")
parser.add_argument('--endianness', '-e', type=str, help='Valid options [little, big] default: little', default="little")
parser.add_argument( 'target', type=str, help='Path to target file/directory')
parser.add_argument( 'output', type=str, help='Path to the destination file/directory')
args = parser.parse_args()


# args.target, args.output, args.pack, args.extract)

if args.mode.lower() not in ["extract", "e", "pack", "p"]:
    print(f"{CLI_COLOR.FAIL}Did Not Select Proper Pack/Extract Mode!\n{CLI_COLOR.WARNING}Try -h for more information.{CLI_COLOR.ENDC}")
    quit

if args.mode.lower() in ["extract", "e"]:
    if GCA_Check(args.target):
        file = GCA()
        path = Path(args.output).parent.absolute()
    else:
        file = DAT()
        path = args.output
    print(path)

    if not file.read(args.target):
        print(f"{CLI_COLOR.FAIL}Unable to parse DAT file.{CLI_COLOR.ENDC}")
        quit
    file.extractAll(path)

elif args.mode.lower() in ["pack", "p"]:
    if args.format.lower() not in ["gca", "g", "dat", "d"]:
        print(f"{CLI_COLOR.FAIL}Did Not Select Proper Format Mode!\n{CLI_COLOR.WARNING}Try -h for more information.{CLI_COLOR.ENDC}")
        quit

    if args.format.lower() in ["gca", "g"]:
        file = GCA()
    if args.format.lower() in ["dat", "d"]:
        file = DAT()
        if args.endianness.lower() not in ["little", "big"]:
            print(f"{CLI_COLOR.FAIL}Did Not Select Proper Endianness Mode!\n{CLI_COLOR.WARNING}Try -h for more information.{CLI_COLOR.ENDC}")
        file.setEndianness(args.endianness)

    file.addDir(args.target)
    file.save(args.output)