# -*- coding: utf-8 -*-
# BattleSync: saves full battle results and an in-battle timeline after every battle.
# Loaded by gui.mods, which calls init() and fini().
from gui.mods.battlesync import core


def init():
    core.init()


def fini():
    core.fini()
