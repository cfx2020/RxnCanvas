from PyInstaller.utils.hooks import collect_all, collect_dynamic_libs

datas, binaries, hiddenimports = collect_all("openbabel")
# Format plugins are named mdlformat.so, etc., not lib*.so. PyInstaller's
# default library glob omits them, leaving even the Molfile writer unavailable.
binaries = collect_dynamic_libs("openbabel", search_patterns=["*.dll", "*.dylib", "*.so"])
