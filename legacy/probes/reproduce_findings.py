"""Reproduce the v1 defects listed in docs/audit/v1-repository-audit.md.

Synthetic data only. Needs numpy and scipy: python legacy/probes/reproduce_findings.py legacy/v1
"""
import sys, types, time, re
sys.path.insert(0, sys.argv[1])
import numpy as np
from ai_module.aligner import simple_dtw_band, simple_dtw, ratio_align
from ai_module.analyzer import _joint_angles, analyze_sequences
from ai_module.normalizer import normalize_sequence
z=np.zeros((33,4),np.float32)
print("1 angles for a frame with NO pose:", {k:round(float(v),1) for k,v in _joint_angles(z[:,:3]).items()})
_,s=analyze_sequences([z]*5,[z]*5,[0]*5); print("2 score, two videos with no dancer:", s)
rng=np.random.default_rng(0); base=rng.normal(size=(33,3))
amp=rng.normal(size=(33,3))
def seq(n):
    t=np.linspace(0,1,n); return [np.c_[base+amp*np.sin(np.pi*x),np.ones(33)].astype(np.float32) for x in t]
for I,U in [(100,100),(100,130),(100,60)]:
    a,b=seq(I),seq(U); m=simple_dtw_band(a,b); r=ratio_align(a,b)
    print(f"3 same motion, ideal={I} user={U}: frames mapped to last ideal frame={int((m==m[-1]).sum())}, mean |err| vs true={np.abs(m-r).mean():.1f} frames, fell back to ratio={bool((m==r).all())}, score={analyze_sequences(a,b,m)[1]:.1f}")
p=rng.normal(size=(33,4)).astype(np.float32); q=p.copy(); q[:,:3]=-0.0
_,s=analyze_sequences([p],[q],[0]); print("4 score, random pose vs missing pose:", round(float(s),1))
f=np.ones((33,4),np.float32); f[:,:3]=base; g=f.copy(); g[23,3]=0.1
n=normalize_sequence([f,g,f]); print("5 left-wrist jump when hip confidence dips one frame:", round(float(np.linalg.norm(n[1][15,:3]-n[0][15,:3])),2),"shoulder-widths")
a,b=seq(450),seq(450); t=time.perf_counter(); simple_dtw_band(a,b); print("6 banded DTW 450x450 s:", round(time.perf_counter()-t,2))
