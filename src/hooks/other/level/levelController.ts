import {GPNContext} from "../../../tsclasses/api.ts";
import {executeActions} from "../../../modules/JSONActionsSystem.ts";

export let isGameRunning: () => boolean

export function init(ctx: GPNContext) {
    ctx.events.on("engine:ready", () => {
        const levelController = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/levelController.ts")
        const levelPlay = levelController.LevelPlay
        const proto = levelController.levelController.prototype

        isGameRunning = function () {
            return (levelPlay.component?.gaming === true)
        }


        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "_promise_start",
            handler: async ({args, thisArg, callNext}) => {
                await callNext(...args)

                console.log("Level:", thisArg)
            }
        })


        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "readObj",
            handler: ({ args, thisArg, callNext }) => {
                const obj = args[0];

                switch (obj?.objclass) {
                    case "MaxSunAmountProps":
                    case "LLMaxSunAmountProps":
                        return thisArg.module_MaxSunAmountProps(obj.objdata)
                    case "LLSetOnUpdateActions":
                        return thisArg.module_SetOnUpdateActions(obj.objdata)
                    case "LLSetOnStartActions":
                        return thisArg.module_SetOnStartActions(obj.objdata)
                    case "LLSetColumnLikeYouSeeEm":
                        return thisArg.module_SetColumnLikeYouSeeEm(obj.objdata)
                }

                return callNext(...args)
            }
        })

        proto.module_MaxSunAmountProps = function (data: any) {
            this.MaxSunAmount = data.MaxSunAmount
        }

        proto.module_SetOnStartActions = function (data: any) {
            this.OnStartActions = data.Actions
        }

        proto.module_SetOnUpdateActions = function (data: any) {
            this.OnUpdateActions = data.Actions
        }

        proto.module_SetColumnLikeYouSeeEm = function (data: any) {
            this.ColumnLikeYouSeeEm = data
        }

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "readWave",
            handler: ({ args, thisArg, callNext }) => {
                const obj = args[0];

                switch (obj?.objclass) {
                    case "LLExecuteActions":
                        return thisArg.readWave_ExecuteActions(obj.objdata)
                    case "LLEventUpdateColumnLikeYouSeeEm":
                        return thisArg.module_SetColumnLikeYouSeeEm(obj.objdata)
                }

                return callNext(...args)
            }
        })

        proto.readWave_ExecuteActions = function (data: any) {
            executeActions(data.Actions, {
                target: this,
                source: this
            })
        }

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "gameStart",
            handler: ({ args, thisArg, callNext }) => {
                const result = callNext(...args)

                if (thisArg.OnStartActions) {
                    executeActions(thisArg.OnStartActions, {
                        target: thisArg,
                        source: thisArg
                    })
                }

                return result
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "update",
            handler: ({args, thisArg, callNext}) => {
                callNext(...args)

                const deltaTime = args[0]

                if (thisArg.OnUpdateActions && isGameRunning()) {
                    executeActions(thisArg.OnUpdateActions, {
                        target: thisArg,
                        source: thisArg,
                        deltaTime: deltaTime
                    })
                }
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "module_SetLevelDefinition",
            handler: async ({ args, thisArg, callNext }) => {
                const result = await callNext(...args)

                if ((await ctx.settings.get("disableDialogue")) === true) {
                    thisArg.IntroNarrative = ""
                    thisArg.OutroNarrative = ""
                    return result
                }

                if ((await ctx.settings.get("replayDialogue")) === true) {
                    const definition = thisArg.levelDefinition

                    if (definition) {
                        if (!definition.ReplayIntroNarrative && definition.FirstIntroNarrative) {
                            thisArg.IntroNarrative = definition.FirstIntroNarrative
                        }

                        if (!definition.ReplayOutroNarrative && definition.FirstOutroNarrative) {
                            thisArg.OutroNarrative = definition.FirstOutroNarrative
                        }
                    }
                }

                return result
            }
        })

    })
}