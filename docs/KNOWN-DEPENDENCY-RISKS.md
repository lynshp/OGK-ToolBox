# Known dependency risks

## ImageSharp 3.1.11 — accepted, not fixed

For v1.2.0, the maintainer explicitly accepted the following existing dependency advisories on 2026-11-01. ImageSharp remains pinned to **3.1.11**; this is a risk acceptance, not a security fix. Earlier releases used the same version, which does not establish safety.

- https://github.com/advisories/GHSA-gwg2-r3hj-4w44
- https://github.com/advisories/GHSA-j3p4-wp97-rph4
- https://github.com/advisories/GHSA-j9gm-c75j-xc9q
- https://github.com/advisories/GHSA-jjfr-hcj7-qf5w
- https://github.com/advisories/GHSA-v76p-62qx-wwq2
- https://github.com/advisories/GHSA-wmxv-xphr-5c9g

ImageSharp is used by the resource reader for PNG loading, thumbnail resizing, sprite cropping and image composition. Exploitability of every advisory through these application paths has not been established. Avoid processing untrusted or modified game/resource images.

`Directory.Packages.props` suppresses only these exact advisory URLs, only while `ImageSharpVersion` is `3.1.11`. The infrastructure project emits `OGKSEC001` during restore/build to keep the unresolved acceptance visible. NuGet auditing and warnings-as-errors remain enabled for other findings; newly reported advisories are not covered.

Reassess this exception before the next release and when changing ImageSharp or image processing. Upgrading to a fixed version requires reviewing the applicable Six Labors license and rerunning resource/image tests. This exception does not change licensing requirements or bypass license checks.
