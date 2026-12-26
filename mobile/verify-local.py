"""Inspect the known unsigned, loopback-only C6 outputs on macOS."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import os
import plistlib
import subprocess
import sys
import tempfile

def require(ok, message):
    if not ok:
        raise ValueError(message)

def command(*args, expected=0):
    proc = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
    require(proc.returncode == expected, f'Kiểm tra {args[0]} thất bại.')
    return proc.stdout

def verify(path, tools):
    with ZipFile(path) as z:
        names = z.namelist()
        require(len(names) == len(set(names)) and z.testzip() is None, 'Lỗi nội dung nén')
        require(not any('integration_test' in n or n.endswith(('.RSA','.DSA','.EC','.mobileprovision')) for n in names), 'Có mã thử hoặc chữ ký')
        if path.suffix == '.zip':
            info = plistlib.loads(z.read('Runner.app/Info.plist'))
            require(info['CFBundleIdentifier'] == 'vn.devone.thaiSon' and info['CFBundleVersion'] == '1'
                    and info['CFBundleShortVersionString'] == '1.0.0', 'Sai bản iOS')
            require('Runner.app/_CodeSignature/CodeResources' not in names, 'Có chữ ký iOS')
            with tempfile.TemporaryDirectory() as tmp:
                binary = Path(tmp, 'Runner')
                binary.write_bytes(z.read('Runner.app/Runner'))
                require('not signed at all' in command('codesign','-dv',binary,expected=1), 'Kiểm tra chữ ký Runner')
            libs = ['Runner.app/Frameworks/App.framework/App']
        else:
            apk = path.suffix == '.apk'
            prefix = '' if apk else 'base/'
            libs = [prefix+'lib/'+abi+'/libapp.so' for abi in ('armeabi-v7a','arm64-v8a','x86_64')]
            if apk:
                info = command(tools/'aapt','dump','badging',path)
                require("name='vn.devone.thai_son' versionCode='1' versionName='1.0.0'" in info
                        and 'application-debuggable' not in info, 'Sai gói Android')
                require('Missing META-INF/MANIFEST.MF' in command(tools/'apksigner','verify',path,expected=1), 'Kiểm tra chữ ký APK')
            else:
                require(b'vn.devone.thai_son' in z.read('base/manifest/AndroidManifest.xml'), 'Sai ứng dụng AAB')
                require('jar is unsigned' in command('jarsigner','-verify',path), 'Kiểm tra chữ ký AAB')
        for lib in libs:
            data = z.read(lib)
            require(b'https://127.0.0.1:4181' in data and not any(x in data for x in
                    (b'--uat-',b'thaison-devone-uat',b'THAISON_SCREEN_',b'TEST_USB')), 'Kiểm tra địa chỉ hoặc mã thử')
        return [sha256(z.read(lib)).hexdigest() for lib in libs]

if __name__ == '__main__':
    root = Path(sys.argv[1])
    tools = Path(os.environ['ANDROID_HOME'],'build-tools','36.0.0')
    files = [root/name for name in ['app-release-unsigned.apk','app-release-unsigned.aab','ThaiSon-iOS-Release-unsigned.zip']]
    apk, bundle, ios = [verify(path, tools) for path in files]
    require(apk == bundle, 'Mã Dart của APK và AAB khác nhau')
    for path in files:
        print(sha256(path.read_bytes()).hexdigest(), path.name, sep='  ')
